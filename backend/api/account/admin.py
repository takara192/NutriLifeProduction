from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from ..db import Db, get_db
from .auth import hash_password, require_admin, revoke_sessions, validate_email
from .common import dump_json, load_json, lock_user, stamp, uid
from .email import gmail, require_mail, stage_code

router = APIRouter(prefix="/api/admin", tags=["administration"])
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=500)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
UserId = Annotated[str, Path(pattern=r"^[a-f0-9]{32}$")]
Role = Literal["admin", "member"]
Status = Literal["active", "inactive", "all"]
USER_FIELDS = "u.id, u.email, u.role, u.is_active, u.created, u.revision, p.name, u.email_verified_at, u.email_verification_required"
USER_JOIN = "FROM users u LEFT JOIN profiles p ON p.user_id = u.id"


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str
    name: Name
    password: str = Field(min_length=10, max_length=128)
    role: Role
    is_active: bool
    reason: Reason

    @field_validator("email")
    @classmethod
    def gmail_address(cls, value):
        return gmail(validate_email(value))


class UserPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Role
    is_active: bool
    revision: int = Field(ge=1)
    name: Name | None = None
    email: str | None = None
    reason: Reason

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        return gmail(validate_email(value)) if value is not None else None


class ReasonOnly(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: Reason


class WithRevision(ReasonOnly):
    revision: int = Field(ge=1)


def like(value):
    clean = value.strip().replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[")
    return "%" + clean + "%"


async def lock_admin(db, user):
    await db.fetch_one("SELECT id FROM admin_lock WITH (UPDLOCK, HOLDLOCK) WHERE id = 1")
    actor = await lock_user(db, user["id"])
    if (not actor or actor["role"] != "admin" or not actor["is_active"] or actor["email_verification_required"]
            or not await db.fetch_one(
                "SELECT id FROM sessions WHERE id = :session AND user_id = :id AND revoked IS NULL AND expires > :now",
                {"session": user["session_id"], "id": user["id"], "now": stamp()},
            )):
        raise HTTPException(403, "Bạn không còn quyền quản trị.")
    return actor["id"]


async def audit(db, actor_id, action, target, details):
    await db.execute(
        "INSERT INTO admin_audit (actor_id, action, target_id, details, created) VALUES (:actor, :action, :target, :details, :now)",
        {"actor": actor_id, "action": action, "target": str(target), "details": dump_json(details), "now": stamp()},
    )


async def paginate(db, joins, conditions, order, fields, params, page, size=20):
    query = f"{joins} {conditions}"
    result = await db.scalar(f"SELECT COUNT(*) {query}", params)
    items = await db.fetch_all(f"SELECT {fields} {query} ORDER BY {order} OFFSET :offset ROWS FETCH NEXT :size ROWS ONLY",
                               {**params, "offset": (page - 1) * size, "size": size})
    return {"items": items, "total": result, "page": page, "page_size": size}


@router.get("/overview")
async def overview(_=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    tables = ("users", "foods", "Recipes", "WeeklyPlans", "meals", "water_entries", "workouts", "reminderrules")
    counts = {table: await db.scalar(f"SELECT COUNT_BIG(*) FROM {table}") for table in tables}
    active = await db.scalar("SELECT COUNT_BIG(*) FROM sessions WHERE revoked IS NULL AND expires > :now", {"now": stamp()})
    disabled = await db.scalar("SELECT COUNT_BIG(*) FROM users WHERE is_active = 0")
    pending = await db.scalar("SELECT COUNT_BIG(*) FROM pushdeliveries WHERE status IN ('pending', 'failed')")
    return {"counts": counts, "active_sessions": active, "disabled_users": disabled,
            "pending_push": pending, "database": "connected", "checked_at": stamp()}


@router.get("/users")
async def list_users(page: int = Query(1, ge=1, le=100000), q: str = Query("", max_length=100), status: Status = "all",
                     role: Literal["member", "admin", "all"] = "all", _=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    conditions = "WHERE u.email LIKE :pattern ESCAPE N'~'"
    if status != "all":
        conditions += " AND u.is_active = :active"
    if role != "all":
        conditions += " AND u.role = :role"
    return await paginate(db, USER_JOIN, conditions, "u.created DESC, u.id", USER_FIELDS,
                          {"pattern": like(q), "active": status == "active", "role": role}, page)


@router.get("/users/{user_id}")
async def show_user(user_id: UserId, actor=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    user = await db.fetch_one(f"SELECT {USER_FIELDS} {USER_JOIN} WHERE u.id = :id", {"id": user_id})
    if not user:
        raise HTTPException(404, "Không tìm thấy tài khoản.")
    sessions = await db.fetch_all("SELECT TOP (100) id, device, created, last_seen, expires FROM sessions "
                                  "WHERE user_id = :id AND revoked IS NULL AND expires > :now ORDER BY created DESC",
                                  {"id": user_id, "now": stamp()})
    linked = await db.fetch_one("SELECT subject FROM googleidentities WHERE user_id = :id", {"id": user_id})
    return {"user": user, "sessions": sessions, "google_linked": bool(linked), "can_revoke_sessions": actor["id"] != user_id}


async def ensure_other_admin(db, target, role, active):
    if target["role"] == "admin" and target["is_active"] and (role != "admin" or not active):
        other = await db.fetch_one("SELECT TOP (1) id FROM users WHERE role = 'admin' AND is_active = 1 AND id <> :id",
                                   {"id": target["id"]})
        if other is None:
            raise HTTPException(409, "Phải giữ ít nhất một quản trị viên hoạt động.")


async def update_name(db, owner, name):
    params = {"id": owner, "name": name}
    updated = await db.execute("UPDATE profiles SET name = :name WHERE user_id = :id", params)
    if not updated:
        await db.execute(
            "INSERT INTO profiles (user_id, name, dietary_preferences, allergies) VALUES (:id, :name, N'[]', N'[]')",
            params,
        )


@router.post("/users", status_code=201)
async def add_user(body: UserCreate, user=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    require_mail()
    password = await hash_password(body.password)
    actor = await lock_admin(db, user)
    existing = await db.fetch_one("SELECT id FROM users WITH (UPDLOCK, HOLDLOCK) WHERE email = :email", {"email": body.email})
    if existing:
        raise HTTPException(409, "Email đã có tài khoản.")
    user_id = uid()
    await db.execute(
        "INSERT INTO users (id, email, password, created, role, is_active, email_verification_required) "
        "VALUES (:id, :email, :password, :now, :role, :active, 1)",
        {"id": user_id, "email": body.email, "password": password, "now": stamp(),
         "role": body.role, "active": body.is_active},
    )
    await update_name(db, user_id, body.name)
    await audit(db, actor, "user.create", user_id, {**body.model_dump(exclude={"password"}), "verification_required": True})
    prepared = await stage_code(db, {"id": user_id, "email": body.email}, None, password)
    return {"id": user_id, **prepared}


@router.patch("/users/{user_id}", status_code=204)
async def edit_user(user_id: UserId, body: UserPatch, user=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    actor = await lock_admin(db, user)
    target = await lock_user(db, user_id)
    if not target:
        raise HTTPException(404, "Không tìm thấy tài khoản.")
    if target["revision"] != body.revision:
        raise HTTPException(409, "Tài khoản vừa thay đổi. Hãy tải lại.")
    if actor == user_id and (not body.is_active or body.role != "admin"):
        raise HTTPException(409, "Không thể tự khóa hoặc tự hạ quyền.")
    await ensure_other_admin(db, target, body.role, body.is_active)
    new_email = body.email or target["email"]
    changed_email = new_email != target["email"]
    if changed_email:
        require_mail()
        if await db.fetch_one("SELECT subject FROM googleidentities WHERE user_id = :id", {"id": user_id}):
            raise HTTPException(409, "Email đang liên kết Google. Không thể đổi email đăng nhập trực tiếp.")
        if await db.fetch_one("SELECT id FROM users WITH (UPDLOCK, HOLDLOCK) WHERE email = :email", {"email": new_email}):
            raise HTTPException(409, "Email đã có tài khoản.")
        await db.execute("UPDATE passwordresetrequests SET expires = :now WHERE user_id = :id AND used IS NULL",
                         {"now": stamp(), "id": user_id})
    if body.name is not None:
        await update_name(db, user_id, body.name)
    await db.execute(
        "UPDATE users SET email = :email, email_verified_at = :verified, email_verification_required = :needs_verification, "
        "role = :role, is_active = :active, revision = revision + 1 WHERE id = :id",
        {"id": user_id, "email": new_email, "verified": None if changed_email else target["email_verified_at"],
         "needs_verification": True if changed_email else target["email_verification_required"],
         "role": body.role, "active": body.is_active},
    )
    if changed_email or not body.is_active or target["role"] != body.role:
        await revoke_sessions(db, user_id)
    await audit(db, actor, "user.update", user_id,
                {"before": {"role": target["role"], "is_active": bool(target["is_active"])},
                 "after": body.model_dump(exclude_none=True, exclude={"revision", "reason"}), "reason": body.reason})
    if changed_email:
        await db.execute("DELETE FROM emailverifications WHERE user_id = :id", {"id": user_id})
        await stage_code(db, {"id": user_id, "email": new_email}, None, target["password"])


@router.delete("/users/{user_id}", status_code=204)
async def disable_user(user_id: UserId, body: WithRevision, user=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    actor = await lock_admin(db, user)
    if actor == user_id:
        raise HTTPException(409, "Không thể tự xóa tài khoản quản trị đang sử dụng.")
    target = await lock_user(db, user_id)
    if not target:
        raise HTTPException(404, "Không tìm thấy tài khoản.")
    if target["revision"] != body.revision:
        raise HTTPException(409, "Tài khoản vừa thay đổi. Hãy tải lại.")
    await ensure_other_admin(db, target, target["role"], False)
    await db.execute("UPDATE users SET is_active = 0, revision = revision + 1 WHERE id = :id", {"id": user_id})
    await revoke_sessions(db, user_id)
    await audit(db, actor, "user.delete", user_id, {"soft_delete": True, "reason": body.reason})


@router.post("/users/{user_id}/revoke-sessions", status_code=204)
async def revoke_user(user_id: UserId, body: ReasonOnly, user=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    actor = await lock_admin(db, user)
    if actor == user_id:
        raise HTTPException(409, "Dùng mục Tài khoản để quản lý phiên của chính bạn.")
    if not await lock_user(db, user_id):
        raise HTTPException(404, "Không tìm thấy tài khoản.")
    affected = await db.execute("UPDATE sessions SET revoked = :now WHERE user_id = :id AND revoked IS NULL",
                                {"now": stamp(), "id": user_id})
    await audit(db, actor, "user.revoke_sessions", user_id, {"affected": affected, "reason": body.reason})


@router.get("/audit")
async def audit_entries(page: int = Query(1, ge=1, le=100000), q: str = Query("", max_length=100),
                        _=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    result = await paginate(db, "FROM admin_audit a LEFT JOIN users u ON u.id = a.actor_id",
                            "WHERE a.action LIKE :q ESCAPE N'~' OR a.target_id LIKE :q ESCAPE N'~' OR u.email LIKE :q ESCAPE N'~'",
                            "a.id DESC", "a.id, a.actor_id, u.email, a.action, a.target_id, a.details, a.created",
                            {"q": like(q)}, page)
    result["items"] = [{**row, "details": load_json(row["details"], {})} for row in result["items"]]
    return result
