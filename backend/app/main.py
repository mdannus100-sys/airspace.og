"""FastAPI application factory."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import Settings, get_settings
from .db import init_engine, session_factory
from .deps import enforce_csrf
from .routers import account, auth, bookings, catalog
from .security import passwords
from .security.middleware import BodySizeLimitMiddleware, ProxyAuthMiddleware, SecurityHeadersMiddleware
from .security.ratelimit import RateLimiter

log = logging.getLogger("airspace")
BACKEND_ROOT = Path(__file__).resolve().parent.parent

# Routes reachable without a session. Everything else must depend on ``require_user``;
# tests/test_access_control.py enforces this deny-by-default rule.
PUBLIC_ROUTES = {
    ("GET", "/api/health"),
    ("GET", "/api/auth/session"),
    ("POST", "/api/auth/register"),
    ("POST", "/api/auth/login"),
    ("POST", "/api/auth/logout"),
    ("POST", "/api/auth/password-reset/request"),
    ("POST", "/api/auth/password-reset/confirm"),
    ("GET", "/api/airports"),
    ("GET", "/api/airports/{iata}/destinations"),
    ("GET", "/api/aircraft"),
    ("GET", "/api/aircraft/{code}"),
    ("GET", "/api/flights/search"),
    ("GET", "/api/flights/{flight_id}/seatmap"),
}


def run_migrations(url: str) -> None:
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    cfg.set_main_option("sqlalchemy.url", url)
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "head")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    init_engine(settings.database_url)
    passwords.configure(settings)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if settings.auto_seed and settings.environment == "development":
            from .seed import seed

            run_migrations(settings.migration_database_url or settings.database_url)
            with session_factory()() as db:
                seed(db, days=settings.seed_days)
        yield

    is_prod = settings.environment == "production"
    app = FastAPI(
        title="airspace.og demo API",
        version="1.0.0",
        description="Demo Experience — No Real Tickets Issued.",
        docs_url=None if is_prod else "/api/docs",
        openapi_url=None if is_prod else "/api/openapi.json",
        redoc_url=None,
        lifespan=lifespan,
        dependencies=[Depends(enforce_csrf)],
    )
    app.state.settings = settings
    app.state.rate_limiter = RateLimiter(enabled=settings.rate_limit_enabled)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.trusted_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH"],
        allow_headers=["Content-Type", "X-CSRF-Token", "Idempotency-Key"],
        max_age=600,
    )
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_body_bytes)
    if settings.proxy_secret:
        app.add_middleware(ProxyAuthMiddleware, secret=settings.proxy_secret, exempt_paths=("/api/health",))
    app.add_middleware(SecurityHeadersMiddleware, hsts=is_prod, docs_paths=("/api/docs",))

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_request: Request, exc: RequestValidationError):
        errors = []
        for err in exc.errors():
            loc = [str(p) for p in err.get("loc", ()) if p != "body"]
            msg = str(err.get("msg", "Invalid value")).removeprefix("Value error, ")
            errors.append({"field": ".".join(loc), "message": msg})
        return JSONResponse(status_code=422, content={"detail": "Please check the highlighted fields.", "errors": errors})

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        request_id = request.scope.get("state", {}).get("request_id", "-")
        log.exception("unhandled error request_id=%s path=%s", request_id, request.url.path)
        return JSONResponse(
            status_code=500,
            content={"detail": "Something went wrong on our side. Please try again.", "requestId": request_id},
        )

    @app.get("/api/health", tags=["meta"])
    def health() -> dict:
        return {"status": "ok", "demo": True, "notice": "Demo Experience — No Real Tickets Issued."}

    app.include_router(auth.router)
    app.include_router(account.router)
    app.include_router(catalog.router)
    app.include_router(bookings.router)
    return app


def _default_app() -> FastAPI:  # pragma: no cover - uvicorn entrypoint
    return create_app()
