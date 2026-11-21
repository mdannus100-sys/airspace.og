"""Server-side sessions (ASVS V3): hashed identifiers, idle + absolute expiry, revocation."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from fastapi import Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..config import Settings
from ..models import User, UserSession, utcnow
from .tokens import hash_token, new_token

TOUCH_INTERVAL = timedelta(seconds=60)


def create_session(db: Session, user: User, settings: Settings) -> tuple[str, UserSession]:
    token = new_token()
    now = utcnow()
    record = UserSession(
        id=hash_token(token),
        user_id=user.id,
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(hours=settings.session_absolute_hours),
    )
    db.add(record)
    db.flush()
    return token, record


def resolve_session(db: Session, token: str | None, settings: Settings) -> UserSession | None:
    if not token or len(token) > 128:
        return None
    record = db.get(UserSession, hash_token(token))
    if record is None or record.revoked_at is not None:
        return None
    now = utcnow()
    if record.expires_at <= now:
        return None
    if record.last_seen_at + timedelta(minutes=settings.session_idle_minutes) <= now:
        record.revoked_at = now
        db.commit()
        return None
    if now - record.last_seen_at >= TOUCH_INTERVAL:
        record.last_seen_at = now
        db.commit()
    return record


def revoke_session(db: Session, record: UserSession) -> None:
    record.revoked_at = utcnow()


def revoke_all_sessions(db: Session, user_id: uuid.UUID, except_id: str | None = None) -> None:
    stmt = (
        update(UserSession)
        .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )
    if except_id is not None:
        stmt = stmt.where(UserSession.id != except_id)
    db.execute(stmt)


def active_session_count(db: Session, user_id: uuid.UUID) -> int:
    now: datetime = utcnow()
    rows = db.scalars(
        select(UserSession.id).where(
            UserSession.user_id == user_id, UserSession.revoked_at.is_(None), UserSession.expires_at > now
        )
    ).all()
    return len(rows)


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        settings.session_cookie,
        token,
        max_age=settings.session_absolute_hours * 3600,
        path="/",
        secure=settings.secure_cookies,
        httponly=True,
        samesite="lax",
    )


def clear_session_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        settings.session_cookie, path="/", secure=settings.secure_cookies, httponly=True, samesite="lax"
    )


def set_csrf_cookie(response: Response, token: str, settings: Settings) -> None:
    # Readable by the SPA only to mirror into a header; it is useless without the HMAC binding.
    response.set_cookie(
        settings.csrf_cookie,
        token,
        max_age=settings.session_absolute_hours * 3600,
        path="/",
        secure=settings.secure_cookies,
        httponly=False,
        samesite="strict",
    )
