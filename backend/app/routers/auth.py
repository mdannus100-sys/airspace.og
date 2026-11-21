"""Authentication: session bootstrap, registration, login, logout and password reset."""

from __future__ import annotations

import logging
from datetime import timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import select, update

from ..deps import ContextDep, DbDep, LimiterDep, SettingsDep, client_ip
from ..models import PasswordResetToken, User, utcnow
from ..schemas import LoginIn, MessageOut, RegisterIn, ResetConfirmIn, ResetRequestIn, SessionOut, UserOut
from ..security import mailer
from ..security.passwords import dummy_verify, hash_password, needs_rehash, password_problems, verify_password
from ..security.sessions import (
    clear_session_cookie,
    create_session,
    revoke_all_sessions,
    revoke_session,
    set_csrf_cookie,
    set_session_cookie,
)
from ..security.tokens import hash_token, issue_csrf_token, new_token

router = APIRouter(prefix="/api/auth", tags=["auth"])
log = logging.getLogger("airspace.auth")

GENERIC_LOGIN_ERROR = "Incorrect e-mail address or password."
WINDOW_15M = 15 * 60


def session_payload(response: Response, settings, binding: str, user: User | None) -> SessionOut:
    csrf = issue_csrf_token(settings.secret_key, binding)
    set_csrf_cookie(response, csrf, settings)
    return SessionOut(
        authenticated=user is not None,
        user=UserOut.model_validate(user) if user else None,
        csrf_token=csrf,
    )


@router.get("/session", response_model=SessionOut)
def get_session(response: Response, ctx: ContextDep, settings: SettingsDep) -> SessionOut:
    """Bootstrap: returns the current user (if any) and a CSRF token bound to the session."""
    return session_payload(response, settings, ctx.csrf_binding, ctx.user)


@router.post("/register", response_model=SessionOut, status_code=status.HTTP_201_CREATED)
def register(
    body: RegisterIn, request: Request, response: Response, db: DbDep, settings: SettingsDep, limiter: LimiterDep, ctx: ContextDep
) -> SessionOut:
    limiter.hit("register", client_ip(request, settings), limit=10, window=3600)
    problems = password_problems(body.password, body.email)
    if problems:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, " ".join(problems))
    if db.scalar(select(User.id).where(User.email == body.email)) is not None:
        # Without an e-mail verification step this unavoidably signals that the account exists;
        # it is rate-limited and documented in docs/SECURITY.md.
        raise HTTPException(status.HTTP_409_CONFLICT, "We couldn't create an account with those details.")
    user = User(email=body.email, password_hash=hash_password(body.password), full_name=body.full_name)
    db.add(user)
    db.flush()
    if ctx.session is not None:
        revoke_session(db, ctx.session)
    token, record = create_session(db, user, settings)
    db.commit()
    log.info("user registered id=%s", user.id)
    set_session_cookie(response, token, settings)
    return session_payload(response, settings, record.id, user)


@router.post("/login", response_model=SessionOut)
def login(
    body: LoginIn, request: Request, response: Response, db: DbDep, settings: SettingsDep, limiter: LimiterDep, ctx: ContextDep
) -> SessionOut:
    ip = client_ip(request, settings)
    limiter.hit("login-ip", ip, limit=30, window=WINDOW_15M)
    limiter.check("login-fail-email", body.email, limit=5, window=WINDOW_15M)

    user = db.scalar(select(User).where(User.email == body.email))
    if user is None:
        dummy_verify(body.password)
        limiter.record("login-fail-email", body.email)
        log.info("login failed (unknown account) ip=%s", ip)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, GENERIC_LOGIN_ERROR)
    if not verify_password(user.password_hash, body.password):
        limiter.record("login-fail-email", body.email)
        log.info("login failed (bad password) user=%s ip=%s", user.id, ip)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, GENERIC_LOGIN_ERROR)

    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
    if ctx.session is not None:  # prevent session fixation: always issue a fresh session
        revoke_session(db, ctx.session)
    token, record = create_session(db, user, settings)
    db.commit()
    log.info("login ok user=%s", user.id)
    set_session_cookie(response, token, settings)
    return session_payload(response, settings, record.id, user)


@router.post("/logout", response_model=SessionOut)
def logout(response: Response, db: DbDep, settings: SettingsDep, ctx: ContextDep) -> SessionOut:
    if ctx.session is not None:
        revoke_session(db, ctx.session)
        db.commit()
    clear_session_cookie(response, settings)
    return session_payload(response, settings, "anon", None)


@router.post("/password-reset/request", response_model=MessageOut, status_code=status.HTTP_202_ACCEPTED)
def request_password_reset(
    body: ResetRequestIn, request: Request, db: DbDep, settings: SettingsDep, limiter: LimiterDep
) -> MessageOut:
    limiter.hit("reset-ip", client_ip(request, settings), limit=10, window=WINDOW_15M)
    limiter.hit("reset-email", body.email, limit=3, window=WINDOW_15M)
    user = db.scalar(select(User).where(User.email == body.email))
    if user is not None:
        now = utcnow()
        db.execute(
            update(PasswordResetToken)
            .where(PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None))
            .values(used_at=now)
        )
        token = new_token()
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(token),
                created_at=now,
                expires_at=now + timedelta(minutes=settings.reset_token_minutes),
            )
        )
        db.commit()
        mailer.send_password_reset(settings.environment, user.email, token, settings.trusted_origins[0])
    else:
        dummy_verify(body.email)  # similar latency whether or not the account exists
    return MessageOut(detail="If an account exists for that address, we've sent a reset link. It expires in 15 minutes.")


@router.post("/password-reset/confirm", response_model=MessageOut)
def confirm_password_reset(
    body: ResetConfirmIn, request: Request, response: Response, db: DbDep, settings: SettingsDep, limiter: LimiterDep
) -> MessageOut:
    limiter.hit("reset-confirm-ip", client_ip(request, settings), limit=10, window=WINDOW_15M)
    now = utcnow()
    record = db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_token(body.token)).with_for_update()
    )
    if record is None or record.used_at is not None or record.expires_at <= now:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This reset link is invalid or has expired.")
    user = db.get(User, record.user_id)
    if user is None:  # pragma: no cover - cascades make this unreachable
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This reset link is invalid or has expired.")
    problems = password_problems(body.new_password, user.email)
    if problems:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, " ".join(problems))
    record.used_at = now
    user.password_hash = hash_password(body.new_password)
    user.password_changed_at = now
    revoke_all_sessions(db, user.id)
    db.commit()
    clear_session_cookie(response, settings)
    log.info("password reset completed user=%s", user.id)
    return MessageOut(detail="Your password has been reset. Please sign in.")
