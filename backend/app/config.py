"""Application configuration.

All settings come from environment variables prefixed with ``ASO_`` (or a local ``.env`` file,
which must never be committed). Production refuses to start with unsafe values.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "dev-only-insecure-secret-key-change-me-0123456789"
DEV_DATABASE = f"sqlite:///{(Path(__file__).resolve().parent.parent / 'airspace_dev.db').as_posix()}"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ASO_", env_file=".env", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"

    # Application (least-privilege) credentials. Migrations use a separate, more privileged URL.
    database_url: str = DEV_DATABASE
    migration_database_url: str | None = None

    secret_key: str = Field(default=DEV_SECRET, min_length=32)
    trusted_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    session_idle_minutes: int = 30
    session_absolute_hours: int = 12
    hold_minutes: int = 15
    reset_token_minutes: int = 15
    max_pending_bookings: int = 3

    max_body_bytes: int = 32 * 1024

    argon2_time_cost: int = 3
    argon2_memory_kib: int = 64 * 1024
    argon2_parallelism: int = 2

    rate_limit_enabled: bool = True
    # Only enable when the API is reachable exclusively through a trusted proxy (the Next.js
    # frontend / platform load balancer) that sets X-Forwarded-For.
    trust_forwarded_for: bool = False
    # Shared secret between the Next.js proxy and this API. When set, every /api request except the
    # health check must carry it, so the API is reachable only through the frontend proxy, and the
    # client IP the proxy reports (X-ASO-Client-IP) can be trusted for rate limiting.
    proxy_secret: str | None = Field(default=None, min_length=32)

    auto_seed: bool = True
    seed_days: int = 120
    cookie_secure: bool | None = None
    log_level: str = "INFO"

    @field_validator("database_url", "migration_database_url")
    @classmethod
    def _normalise_database_url(cls, value: str | None) -> str | None:
        # Hosting platforms hand out postgres:// or postgresql:// URLs; use the psycopg 3 driver.
        if value is None:
            return value
        for prefix in ("postgres://", "postgresql://"):
            if value.startswith(prefix):
                return "postgresql+psycopg://" + value[len(prefix) :]
        return value

    @model_validator(mode="after")
    def _production_guards(self) -> "Settings":
        if self.environment != "production":
            return self
        problems: list[str] = []
        # 43+ characters = at least 256 bits when base64-encoded (e.g. a platform-generated secret).
        if self.secret_key == DEV_SECRET or len(self.secret_key) < 43:
            problems.append("ASO_SECRET_KEY must be a unique random value of at least 43 characters")
        if not self.database_url.startswith("postgresql"):
            problems.append("production requires PostgreSQL")
        # Require TLS to the database: add sslmode=require when the URL does not choose a mode.
        for attr in ("database_url", "migration_database_url"):
            url = getattr(self, attr)
            if url and url.startswith("postgresql") and "sslmode=" not in url:
                setattr(self, attr, url + ("&" if "?" in url else "?") + "sslmode=require")
        if "sslmode=require" not in self.database_url and "sslmode=verify-full" not in self.database_url:
            problems.append("production database connections must use sslmode=require or verify-full")
        if any(not o.startswith("https://") for o in self.trusted_origins):
            problems.append("production trusted origins must be https://")
        if self.cookie_secure is False:
            problems.append("cookies must be Secure in production")
        if problems:
            raise ValueError("; ".join(problems))
        self.auto_seed = False
        return self

    @property
    def secure_cookies(self) -> bool:
        if self.cookie_secure is not None:
            return self.cookie_secure
        return self.environment == "production"

    @property
    def session_cookie(self) -> str:
        # __Host- prefix: Secure, Path=/, no Domain — only possible over HTTPS.
        return "__Host-aso_session" if self.secure_cookies else "aso_session"

    @property
    def csrf_cookie(self) -> str:
        return "__Host-aso_csrf" if self.secure_cookies else "aso_csrf"

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
