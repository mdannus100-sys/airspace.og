"""Request-scoped dependencies: settings, session resolution, CSRF enforcement and authorisation."""

from __future__ import annotations

import hmac
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from .config import Settings
from .db import get_db
from .models import User, UserSession
from .security.ratelimit import RateLimiter
from .security.sessions import resolve_session
from .security.tokens import verify_csrf_token

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def get_rate_limiter(request: Request) -> RateLimiter:
    return request.app.state.rate_limiter


SettingsDep = Annotated[Settings, Depends(get_settings_dep)]
DbDep = Annotated[Session, Depends(get_db)]
LimiterDep = Annotated[RateLimiter, Depends(get_rate_limiter)]


@dataclass
class RequestContext:
    session: UserSession | None
    user: User | None

    @property
    def csrf_binding(self) -> str:
        return self.session.id if self.session else "anon"


def get_context(request: Request, db: DbDep, settings: SettingsDep) -> RequestContext:
    token = request.cookies.get(settings.session_cookie)
    record = resolve_session(db, token, settings)
    return RequestContext(session=record, user=record.user if record else None)


ContextDep = Annotated[RequestContext, Depends(get_context)]


def client_ip(request: Request, settings: Settings) -> str:
    if settings.proxy_secret:
        # ProxyAuthMiddleware has already verified that this request came through our proxy.
        reported = request.headers.get("x-aso-client-ip")
        if reported:
            return reported.strip()[:64]
    if settings.trust_forwarded_for:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()[:64]
    return request.client.host if request.client else "unknown"


def enforce_csrf(request: Request, ctx: ContextDep, settings: SettingsDep) -> None:
    """Applied globally: every state-changing request must pass Origin and signed-token checks."""
    if request.method in SAFE_METHODS:
        return
    origin = request.headers.get("origin")
    if origin is not None and origin not in settings.trusted_origins:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Cross-origin request rejected.")
    if origin is None and request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Cross-origin request rejected.")

    header = request.headers.get("x-csrf-token", "")
    cookie = request.cookies.get(settings.csrf_cookie, "")
    if (
        not header
        or not cookie
        or len(header) > 200
        or not hmac.compare_digest(header, cookie)
        or not verify_csrf_token(settings.secret_key, ctx.csrf_binding, header)
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Missing or invalid CSRF token.")


def require_user(ctx: ContextDep) -> User:
    if ctx.user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Authentication required.")
    return ctx.user


CurrentUser = Annotated[User, Depends(require_user)]
