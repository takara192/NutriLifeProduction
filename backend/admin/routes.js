import { gmailEmail } from "../account/src/email-verification.js";
import { mountCrud } from "./crud.js";
import express from "express";
import { z } from "zod";
import { AccountError, parse, stamp } from "../account/src/common.js";
import { transaction } from "../db/transaction.ts";
import { mountWorkoutAdmin } from "../workout/src/library/routes.js";
import { mountWorkoutStatistics } from "../workout/src/execution/admin.js";

const reason = z.string().trim().min(5).max(500);
const userId = z.string().regex(/^[a-f0-9]{32}$/);
const numberId = z.coerce.number().int().positive().safe();
const pageInput = z.object({ page: z.coerce.number().int().min(1).max(100000).default(1),
  q: z.string().trim().max(100).default(""), status: z.enum(["all", "active", "inactive"]).default("all"),
  role: z.enum(["all", "member", "admin"]).default("all") });
const nutrient = z.number().finite().min(0).max(99999.9).multipleOf(0.1);
export const foodInput = z.strictObject({
  name: z.string().trim().min(1).max(120), category: z.string().trim().min(1).max(40),
  calories: nutrient, protein: nutrient, carbs: nutrient, fat: nutrient,
  is_active: z.boolean(), revision: z.number().int().positive().optional(), reason,
  servings: z.array(z.strictObject({ name: z.string().trim().min(1).max(80), grams: z.number().finite().positive().max(999999.9).multipleOf(0.1) }))
    .min(1).max(30).refine(rows => new Set(rows.map(r => r.name.toLocaleLowerCase("vi"))).size === rows.length, "Tên khẩu phần không được trùng"),
});
export async function audit(db, actor, action, target, details) {
  await db("admin_audit").insert({ actor_id: actor, action, target_id: String(target), details: JSON.stringify(details), created: stamp() });
}
export async function adminWrite(db, auth, req, action) {
  return transaction(db, async trx => {
    // Serialize privilege changes, including bootstrap, then recheck permissions inside the write transaction.
    await trx("admin_lock").where({ id: 1 }).forUpdate().first();
    const session = await auth.identify(req, trx);
    const actor = session && await trx("users").where({ id: session.user_id, role: "admin", is_active: 1 }).forUpdate().first("id");
    if (!actor) throw new AccountError(403, "Bạn không còn quyền quản trị.");
    return action(trx, actor.id);
  });
}
function filtered(query, input, search, state) {
  if (input.q) query.where(search, "like", `%${input.q}%`);
  if (state && input.status !== "all") query.where(state, input.status === "active" ? 1 : 0);
  return query;
}
async function paginate(query, page, columns) {
  const count = await query.clone().clearSelect().clearOrder().count({ total: "*" }).first();
  return { items: await query.select(columns).limit(20).offset((page - 1) * 20), total: Number(count.total), page, page_size: 20 };
}
const safeUser = ["u.id", "u.email", "u.role", "u.is_active", "u.created", "u.revision", "p.name", "u.email_verified_at", "u.email_verification_required"];

export function mountAdmin(router, db, auth) {
  const admin = express.Router();
  admin.use(auth.required, async (req, _res, next) => {
    const actor = await db("users").where({ id: req.session.user_id, role: "admin", is_active: 1 }).first("id");
    if (!actor) throw new AccountError(403, "Chức năng chỉ dành cho quản trị viên.");
    next();
  });
  admin.get("/overview", async (_req, res) => {
    const counts = {};
    for (const table of ["users", "foods", "Recipes", "WeeklyPlans", "meals", "water_entries", "workouts", "reminderrules"]) {
      const row = await db(table).count({ total: "*" }).first(); counts[table] = Number(row.total);
    }
    const active = await db("sessions").whereNull("revoked").where("expires", ">", stamp()).count({ total: "*" }).first();
    const disabled = await db("users").where({ is_active: 0 }).count({ total: "*" }).first();
    const pending = await db("pushdeliveries").whereIn("status", ["pending", "failed"]).count({ total: "*" }).first();
    res.json({ counts, active_sessions: Number(active.total), disabled_users: Number(disabled.total),
      pending_push: Number(pending.total), database: "connected", checked_at: stamp() });
  });
  admin.get("/users", async (req, res) => {
    const input = parse(pageInput, req.query);
    const query = filtered(db("users as u").leftJoin("profiles as p", "p.user_id", "u.id"), input, "u.email", "u.is_active");
    if (input.role !== "all") query.where("u.role", input.role);
    res.json(await paginate(query.orderBy("u.created", "desc").orderBy("u.id"), input.page, safeUser));
  });
  admin.get("/users/:id", async (req, res) => {
    const id = parse(userId, req.params.id);
    const user = await db("users as u").leftJoin("profiles as p", "p.user_id", "u.id").where("u.id", id).first(safeUser);
    if (!user) throw new AccountError(404, "Không tìm thấy tài khoản.");
    const sessions = await db("sessions").where({ user_id: id }).whereNull("revoked").where("expires", ">", stamp())
      .select("id", "device", "created", "last_seen", "expires").orderBy("created", "desc").limit(100);
    const google = !!await db("googleidentities").where({ user_id: id }).first("user_id");
    res.json({ user, sessions, google_linked: google, can_revoke_sessions: req.session.user_id !== id });
  });
  admin.patch("/users/:id", async (req, res) => {
    const id = parse(userId, req.params.id);
    const input = parse(z.strictObject({ role: z.enum(["member", "admin"]), is_active: z.boolean(), revision: z.number().int().positive(), name: z.string().trim().min(1).max(100).optional(), email: z.string().trim().pipe(z.email().max(254)).transform(v => v.toLowerCase()).optional(), reason }), req.body);
    const prepared = await adminWrite(db, auth, req, async (trx, actor) => {
      const target = await trx("users").where({ id }).forUpdate().first();
      if (!target) throw new AccountError(404, "Không tìm thấy tài khoản.");
      if (target.revision !== input.revision) throw new AccountError(409, "Tài khoản vừa thay đổi. Hãy tải lại.");
      if (actor === id && (!input.is_active || input.role !== "admin")) throw new AccountError(409, "Không thể tự khóa hoặc tự hạ quyền.");
      if (target.role === "admin" && target.is_active && (!input.is_active || input.role !== "admin")) {
        const others = await trx("users").where({ role: "admin", is_active: 1 }).whereNot({ id }).first("id");
        if (!others) throw new AccountError(409, "Phải giữ ít nhất một quản trị viên hoạt động.");
      }
      const changedEmail = input.email && input.email !== target.email;
      if (changedEmail) parse(gmailEmail, input.email);
      if (changedEmail && await trx("googleidentities").where({ user_id: id }).first("subject")) throw new AccountError(409, "Email đang liên kết Google. Không thể đổi email đăng nhập trực tiếp.");
      if (input.name !== undefined) await trx("profiles").insert({ user_id: id, name: input.name, dietary_preferences: "[]", allergies: "[]" }).onConflict("user_id").merge(["name"]);
      if (changedEmail) await trx("passwordresetrequests").where({ user_id: id }).whereNull("used").update({ expires: stamp() });
      await trx("users").where({ id }).update({ ...(input.email ? { email: input.email } : {}), ...(changedEmail ? { email_verified_at: null, email_verification_required: 1 } : {}), role: input.role, is_active: input.is_active, revision: target.revision + 1 });
      if (!input.is_active || target.role !== input.role || changedEmail) await trx("sessions").where({ user_id: id }).whereNull("revoked").update({ revoked: stamp() });
      await audit(trx, actor, "user.update", id, { before: { role: target.role, is_active: !!target.is_active }, after: { role: input.role, is_active: input.is_active, ...(input.name ? { name: input.name } : {}), ...(input.email ? { email: input.email } : {}) }, reason: input.reason });
      if (changedEmail) return auth.verification.prepare(trx, { email: input.email }, target.password);
    });
    if (prepared) await auth.verification.send(prepared);
    res.status(204).end();
  });
  admin.post("/users/:id/revoke-sessions", async (req, res) => {
    const id = parse(userId, req.params.id); const input = parse(z.strictObject({ reason }), req.body);
    await adminWrite(db, auth, req, async (trx, actor) => {
      if (id === actor) throw new AccountError(409, "Dùng mục Tài khoản để quản lý phiên của chính bạn.");
      if (!await trx("users").where({ id }).first("id")) throw new AccountError(404, "Không tìm thấy tài khoản.");
      const affected = await trx("sessions").where({ user_id: id }).whereNull("revoked").update({ revoked: stamp() });
      await audit(trx, actor, "user.revoke_sessions", id, { affected, reason: input.reason });
    }); res.status(204).end();
  });
  admin.get("/foods", async (req, res) => {
    const input = parse(pageInput, req.query);
    const query = filtered(db("foods").whereNull("owner_id"), input, "name", "is_active").orderBy("id", "desc");
    const result = await paginate(query, input.page, ["id", "name", "category", "calories", "protein", "carbs", "fat", "is_active", "revision"]);
    for (const food of result.items) food.servings = await db("food_servings").where({ food_id: food.id }).orderBy("id").select("name", "grams");
    res.json(result);
  });
  async function saveFood(req, res) {
    const id = req.params.id ? parse(numberId, req.params.id) : null;
    const input = parse(foodInput, req.body);
    const result = await adminWrite(db, auth, req, async (trx, actor) => {
      let current;
      if (id) {
        current = await trx("foods").where({ id }).whereNull("owner_id").forUpdate().first();
        if (!current) throw new AccountError(404, "Không tìm thấy thực phẩm dùng chung.");
        if (input.revision !== current.revision) throw new AccountError(409, "Thực phẩm vừa thay đổi. Hãy tải lại.");
      }
      const { servings, reason: why, revision: ignored, ...values } = input;
      values.revision = (current?.revision ?? 0) + 1;
      let foodId = id;
      if (id) await trx("foods").where({ id }).update(values);
      else [foodId] = await trx("foods").insert(values);
      await trx("food_servings").where({ food_id: foodId }).delete();
      await trx("food_servings").insert(servings.map(row => ({ ...row, food_id: foodId })));
      await audit(trx, actor, id ? "food.update" : "food.create", foodId, { ...values, servings, reason: why });
      return { id: foodId };
    }); res.status(id ? 200 : 201).json(result);
  }
  admin.post("/foods", saveFood); admin.put("/foods/:id", saveFood);
  admin.get("/recipes", async (req, res) => {
    const input = parse(pageInput, req.query);
    const query = db("Recipes as r").leftJoin("RecipeVersions as v", "v.id", db.raw("COALESCE(r.publishedVersionId, r.draftVersionId)"));
    if (input.q) query.where("v.title", "like", `%${input.q}%`);
    if (input.status === "active") query.whereNull("r.archivedAt");
    if (input.status === "inactive") query.whereNotNull("r.archivedAt");
    res.json(await paginate(query.orderBy("r.updatedAt", "desc").orderBy("r.id"), input.page,
      ["r.id", "r.ownerId", "r.revision", "r.archivedAt", "r.publishedVersionId", "v.title", "v.state", "v.energyKcal", "r.updatedAt"]));
  });
  admin.get("/recipes/:id", async (req, res) => {
    const id = parse(z.uuid(), req.params.id);
    const recipe = await db("Recipes").where({ id }).first("id", "revision", "ownerId", "archivedAt", "publishedVersionId", "draftVersionId");
    if (!recipe) throw new AccountError(404, "Không tìm thấy công thức.");
    const versions = await db("RecipeVersions").where({ recipeId: id }).whereIn("id", [recipe.publishedVersionId, recipe.draftVersionId].filter(Boolean))
      .select("id", "title", "state", "instructions", "servings", "energyKcal", "proteinG", "carbG", "fatG", "version", "mealTypesJson").orderBy("version", "desc");
    for (const version of versions) version.ingredients = await db("RecipeIngredients").where({ versionId: version.id }).orderBy("position")
      .select("foodId", "displayName", "amount", "unit");
    res.json({ recipe, versions });
  });
  admin.post("/recipes/:id/archive", async (req, res) => {
    const id = parse(z.uuid(), req.params.id); const input = parse(z.strictObject({ revision: z.number().int().positive(), reason }), req.body);
    await adminWrite(db, auth, req, async (trx, actor) => {
      const row = await trx("Recipes").where({ id }).forUpdate().first();
      if (!row) throw new AccountError(404, "Không tìm thấy công thức.");
      if (row.revision !== input.revision || row.archivedAt) throw new AccountError(409, "Công thức đã thay đổi hoặc đã lưu trữ.");
      await trx("Recipes").where({ id }).update({ archivedAt: trx.fn.now(3), updatedAt: trx.fn.now(3), revision: row.revision + 1 });
      await audit(trx, actor, "recipe.archive", id, { reason: input.reason });
    }); res.status(204).end();
  });
  admin.get("/exercises", async (req, res) => {
    const input = parse(pageInput, req.query);
    res.json(await paginate(filtered(db("exercise_types"), input, "name", "is_active").orderBy("display_order").orderBy("id"), input.page,
      ["id", "code", "name", "instructions", "measurement_mode", "display_order", "is_active"]));
  });
  admin.put("/exercises/:id", async (req, res) => {
    const id = parse(z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/), req.params.id);
    const input = parse(z.strictObject({ name: z.string().trim().min(1).max(120), instructions: z.string().trim().min(1).max(5000),
      is_active: z.boolean(), display_order: z.number().int().min(0).max(10000), reason,
      previous: z.string().min(1).max(10000) }), req.body);
    await adminWrite(db, auth, req, async (trx, actor) => {
      const current = await trx("exercise_types").where({ id }).forUpdate().first();
      if (!current) throw new AccountError(404, "Không tìm thấy bài tập.");
      if (JSON.stringify([current.name, current.instructions, !!current.is_active, current.display_order]) !== input.previous) throw new AccountError(409, "Bài tập vừa thay đổi. Hãy tải lại.");
      const { reason: why, previous, ...values } = input;
      await trx("exercise_types").where({ id }).update(values);
      await audit(trx, actor, "exercise.update", id, { ...values, reason: why });
    }); res.status(204).end();
  });
  admin.get("/audit", async (req, res) => {
    const input = parse(pageInput, req.query);
    const query = db("admin_audit as a").leftJoin("users as u", "u.id", "a.actor_id");
    if (input.q) query.where(q => q.where("a.action", "like", `%${input.q}%`).orWhere("a.target_id", "like", `%${input.q}%`).orWhere("u.email", "like", `%${input.q}%`));
    const result = await paginate(query.orderBy("a.id", "desc"), input.page, ["a.id", "a.actor_id", "u.email", "a.action", "a.target_id", "a.details", "a.created"]);
    result.items = result.items.map(row => ({ ...row, details: JSON.parse(row.details) })); res.json(result);
  });
  mountWorkoutAdmin(admin, db, (req, action) => adminWrite(db, auth, req, action), audit);
  mountWorkoutStatistics(admin, db);
  mountCrud(admin, db, auth, { adminWrite, audit });
  router.use("/admin", admin);
}
