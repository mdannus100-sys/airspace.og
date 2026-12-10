"""Hosting configuration: platform database URLs, proxy-only API access and client IP handling."""

from __future__ import annotations

from fastapi.testclient import TestClient
from starlette.requests import Request

from app.config import Settings
from app.deps import client_ip
from app.main import create_app

PROXY_SECRET = "proxy-secret-0123456789abcdef0123456789"


def _prod(**overrides) -> Settings:
    base = dict(
        environment="production",
        database_url="postgresql://app:pw@db.internal/airspace",
        secret_key="B0jrphAPOY7pg92AN0c9MN4yecczLMdwnx4OkA1KFUk=",  # 44-char base64 (256-bit) value
        trusted_origins=["https://airspace.example"],
    )
    return Settings(**(base | overrides))


def test_platform_database_urls_use_psycopg_and_require_tls():
    s = _prod(migration_database_url="postgres://admin:pw@db.internal/airspace?application_name=migrate")
    assert s.database_url == "postgresql+psycopg://app:pw@db.internal/airspace?sslmode=require"
    assert s.migration_database_url == (
        "postgresql+psycopg://admin:pw@db.internal/airspace?application_name=migrate&sslmode=require"
    )


def test_explicit_sslmode_is_kept():
    s = _prod(database_url="postgresql://app:pw@db/airspace?sslmode=verify-full")
    assert s.database_url.endswith("?sslmode=verify-full")


def test_development_urls_are_not_forced_to_tls():
    s = Settings(environment="development", database_url="postgresql://app:pw@localhost/airspace")
    assert s.database_url == "postgresql+psycopg://app:pw@localhost/airspace"


def test_proxy_secret_locks_api_to_the_frontend_proxy(settings):
    app = create_app(settings.model_copy(update={"proxy_secret": PROXY_SECRET}))
    http = TestClient(app, base_url="http://testserver", raise_server_exceptions=False)

    assert http.get("/api/health").status_code == 200  # platform health check stays open
    blocked = http.get("/api/airports")
    assert blocked.status_code == 404
    assert blocked.headers["x-content-type-options"] == "nosniff"
    assert http.get("/api/airports", headers={"X-ASO-Proxy-Secret": "wrong" * 8}).status_code == 404
    assert http.get("/api/airports", headers={"X-ASO-Proxy-Secret": PROXY_SECRET}).status_code == 200


def _request(headers: dict[str, str]) -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "method": "GET", "path": "/", "headers": raw, "client": ("10.0.0.9", 1234)})


def test_client_ip_comes_from_proxy_header_only_when_proxy_secret_is_configured(settings):
    headers = {"X-ASO-Client-IP": "203.0.113.7", "X-Forwarded-For": "198.51.100.1"}
    assert client_ip(_request(headers), settings) == "10.0.0.9"
    locked = settings.model_copy(update={"proxy_secret": PROXY_SECRET})
    assert client_ip(_request(headers), locked) == "203.0.113.7"
    assert client_ip(_request({}), locked) == "10.0.0.9"
