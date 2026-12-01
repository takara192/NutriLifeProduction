from datetime import timedelta

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select

from .auth import cookie, digest
from .db import Session, User, now, stamp


def database(request: Request):
    with request.app.state.database() as db:
        yield db


def current(request: Request, db=Depends(database)):
    state = request.state
    if not state.auth_via_bearer and request.cookies.get(cookie) and request.method not in {"GET", "HEAD", "OPTIONS"}:
        if request.headers.get("x-nutrimate-client") != "web":
            raise HTTPException(403, "Thiếu xác nhận yêu cầu từ web")
    headers = {"WWW-Authenticate": "Bearer"}
    if not state.auth_token:
        raise HTTPException(401, "Vui lòng đăng nhập lại", headers=headers)
    query = select(Session).where(Session.digest == digest(state.auth_token),
                                  Session.revoked.is_(None), Session.expires > stamp())
    if state.auth_claims:
        query = query.where(Session.id == state.auth_claims["sid"], Session.user_id == state.auth_claims["sub"])
    session = db.scalar(query)
    if session is None:
        raise HTTPException(401, "Vui lòng đăng nhập lại", headers=headers)
    # Record activity at most once a minute to avoid a write on every request.
    current_time = now()
    if session.last_seen is None or session.last_seen < stamp(current_time - timedelta(seconds=60)):
        session.last_seen = stamp(current_time)
        db.commit()
    return session


def current_user(session=Depends(current), db=Depends(database)):
    user = db.get(User, session.user_id)
    if user is None:
        raise HTTPException(401, "Vui lòng đăng nhập lại", headers={"WWW-Authenticate": "Bearer"})
    return user
