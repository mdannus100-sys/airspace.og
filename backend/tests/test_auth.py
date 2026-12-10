import datetime as dt

import pytest
from sqlalchemy import select, update

from app.config import Settings
from app.db import session_factory
from app.models import PasswordResetToken, User, UserSession
from app.security import mailer

from .conftest import PASSWORD


def _session_cookie(api) -> str | None:
    return api.http.cookies.get("aso_session")


def test_register_login_logout_round_trip(api):
    user = api.register(email="Ada@Example.com")
    assert user["email"] == "ada@example.com"  # normalised
    assert api.get("/api/account").status_code == 200
    assert api.post("/api/auth/logout").status_code == 200
    assert api.get("/api/account").status_code == 401
    r = api.login("ada@example.com")
    assert r.status_code == 200 and r.json()["authenticated"] is True


def test_password_is_hashed_with_argon2id(api):
    api.register(email="hash@example.com")
    with session_factory()() as db:
        stored = db.scalar(select(User.password_hash).where(User.email == "hash@example.com"))
    assert stored.startswith("$argon2id$") and PASSWORD not in stored


def test_session_cookie_flags(api):
    api.bootstrap()
    r = api.post("/api/auth/register", {"email": "flags@example.com", "password": PASSWORD, "fullName": "Flag Test"})
    cookies = r.headers.get_list("set-cookie")
    session = next(c for c in cookies if c.startswith("aso_session="))
    assert "HttpOnly" in session and "SameSite=lax" in session and "Path=/" in session
    csrf = next(c for c in cookies if c.startswith("aso_csrf="))
    assert "HttpOnly" not in csrf and "SameSite=strict" in csrf
    assert "aso_session" not in r.text  # the token never appears in a response body
    with session_factory()() as db:
        ids = db.scalars(select(UserSession.id)).all()
    assert _session_cookie(api) not in ids  # only the SHA-256 is stored


def test_production_cookies_are_host_prefixed_and_secure():
    s = Settings(
        environment="production",
        database_url="postgresql+psycopg://app@db.internal/airspace?sslmode=require",
        secret_key="x" * 64,
        trusted_origins=["https://airspace.example"],
    )
    assert s.secure_cookies and s.session_cookie == "__Host-aso_session" and s.auto_seed is False


@pytest.mark.parametrize(
    "overrides",
    [
        {"secret_key": "dev-only-insecure-secret-key-change-me-0123456789"},
        {"database_url": "postgresql+psycopg://app@db/airspace?sslmode=disable"},
        {"secret_key": "too-short-0123456789abcdef0123456789"},
        {"database_url": "sqlite:///prod.db"},
        {"trusted_origins": ["http://airspace.example"]},
    ],
)
def test_production_refuses_unsafe_configuration(overrides):
    base = dict(
        environment="production",
        database_url="postgresql+psycopg://app@db/airspace?sslmode=require",
        secret_key="x" * 64,
        trusted_origins=["https://airspace.example"],
    )
    with pytest.raises(ValueError):
        Settings(**(base | overrides))


def test_login_errors_are_generic(api, make_api):
    api.register(email="known@example.com")
    other = make_api()
    wrong_password = other.login("known@example.com", "Not-The-Password-1")
    unknown_user = other.login("nobody@example.com", "Not-The-Password-1")
    assert wrong_password.status_code == unknown_user.status_code == 401
    assert wrong_password.json() == unknown_user.json()


@pytest.mark.parametrize("password", ["short", "password1234", "aaaaaaaaaaaaaaaa", "x" * 129])
def test_password_policy(api, password):
    r = api.post("/api/auth/register", {"email": "weak@example.com", "password": password, "fullName": "Weak"})
    assert r.status_code == 422


def test_registration_rejects_unknown_fields_and_bad_names(api):
    base = {"email": "fields@example.com", "password": PASSWORD, "fullName": "Field Test"}
    assert api.post("/api/auth/register", base | {"role": "admin"}).status_code == 422
    assert api.post("/api/auth/register", base | {"fullName": "<script>alert(1)</script>"}).status_code == 422


def test_duplicate_registration_rejected(api, make_api):
    api.register(email="dupe@example.com")
    r = make_api().post("/api/auth/register", {"email": "DUPE@example.com", "password": PASSWORD, "fullName": "Dupe"})
    assert r.status_code == 409


def test_logout_revokes_session_server_side(api, make_api):
    api.register()
    stolen = _session_cookie(api)
    api.post("/api/auth/logout")
    attacker = make_api()
    attacker.http.cookies.set("aso_session", stolen)
    assert attacker.get("/api/account").status_code == 401


def test_login_issues_new_session_id(api):
    user = api.register()
    first = _session_cookie(api)
    api.login(user["email"])
    assert _session_cookie(api) != first


def test_idle_session_expires(api):
    api.register()
    with session_factory()() as db:
        db.execute(update(UserSession).values(last_seen_at=dt.datetime.now(dt.UTC) - dt.timedelta(minutes=31)))
        db.commit()
    assert api.get("/api/account").status_code == 401


def test_absolute_session_expiry(api):
    api.register()
    with session_factory()() as db:
        db.execute(update(UserSession).values(expires_at=dt.datetime.now(dt.UTC) - dt.timedelta(seconds=1)))
        db.commit()
    assert api.get("/api/account").status_code == 401


def test_login_rate_limit(api, make_api):
    api.register(email="victim@example.com")
    attacker = make_api()
    codes = [attacker.login("victim@example.com", f"Wrong-Password-{i}").status_code for i in range(6)]
    assert codes[:5] == [401] * 5 and codes[5] == 429
    # even the correct password is refused while the account is throttled
    r = attacker.login("victim@example.com")
    assert r.status_code == 429 and "Retry-After" in r.headers


def test_registration_rate_limit(make_api):
    client = make_api()
    codes = [
        client.post("/api/auth/register", {"email": f"rl{i}@example.com", "password": PASSWORD, "fullName": "Rate"}).status_code
        for i in range(11)
    ]
    assert codes.count(201) == 10 and codes[-1] == 429


def _request_reset(api, email: str) -> str:
    r = api.post("/api/auth/password-reset/request", {"email": email})
    assert r.status_code == 202
    return mailer.OUTBOX[-1].token


def test_password_reset_flow_is_single_use_and_revokes_sessions(api, make_api):
    user = api.register(email="reset@example.com")
    token = _request_reset(make_api(), user["email"])
    assert "#token=" in mailer.OUTBOX[-1].body  # token travels in the URL fragment, not the query string

    other = make_api()
    new_password = "A-Brand-New-Passphrase-7"
    r = other.post("/api/auth/password-reset/confirm", {"token": token, "newPassword": new_password})
    assert r.status_code == 200
    assert api.get("/api/account").status_code == 401  # existing sessions revoked
    reuse = other.post("/api/auth/password-reset/confirm", {"token": token, "newPassword": "Yet-Another-Passphrase-8"})
    assert reuse.status_code == 400
    assert other.login(user["email"], PASSWORD).status_code == 401
    assert other.login(user["email"], new_password).status_code == 200


def test_password_reset_token_expires(api, make_api):
    user = api.register(email="expire@example.com")
    token = _request_reset(make_api(), user["email"])
    with session_factory()() as db:
        db.execute(update(PasswordResetToken).values(expires_at=dt.datetime.now(dt.UTC) - dt.timedelta(seconds=1)))
        db.commit()
    r = make_api().post("/api/auth/password-reset/confirm", {"token": token, "newPassword": "A-Brand-New-Passphrase-7"})
    assert r.status_code == 400


def test_new_reset_request_invalidates_older_tokens(api, make_api):
    user = api.register(email="older@example.com")
    first = _request_reset(make_api(), user["email"])
    _request_reset(make_api(), user["email"])
    r = make_api().post("/api/auth/password-reset/confirm", {"token": first, "newPassword": "A-Brand-New-Passphrase-7"})
    assert r.status_code == 400


def test_reset_request_is_generic_for_unknown_accounts(api):
    known = api.register(email="real@example.com")
    a = api.post("/api/auth/password-reset/request", {"email": known["email"]})
    b = api.post("/api/auth/password-reset/request", {"email": "ghost@example.com"})
    assert a.status_code == b.status_code == 202 and a.json() == b.json()
    assert len(mailer.OUTBOX) == 1


def test_reset_request_rate_limited(api):
    codes = [api.post("/api/auth/password-reset/request", {"email": "spam@example.com"}).status_code for _ in range(4)]
    assert codes == [202, 202, 202, 429]


def test_password_change_rotates_all_sessions(api, make_api):
    user = api.register()
    second_device = make_api()
    second_device.login(user["email"])
    old_cookie = _session_cookie(api)
    r = api.post("/api/account/password", {"currentPassword": PASSWORD, "newPassword": "Fresh-Passphrase-Now-1"})
    assert r.status_code == 200
    assert _session_cookie(api) != old_cookie
    assert api.get("/api/account").status_code == 200
    assert second_device.get("/api/account").status_code == 401
    bad = api.post("/api/account/password", {"currentPassword": "wrong-password-xx", "newPassword": "Fresh-Passphrase-Now-2"})
    assert bad.status_code == 400


def test_profile_update_and_export(api):
    api.register()
    r = api.patch("/api/account", {"fullName": "Zoë O'Brien-Smith"})
    assert r.status_code == 200 and r.json()["fullName"] == "Zoë O'Brien-Smith"
    data = api.get("/api/account/data").json()
    assert data["profile"]["fullName"] == "Zoë O'Brien-Smith" and data["bookings"] == []


def test_account_deletion_requires_password_and_removes_data(api, make_api):
    user = api.register(email="leaving@example.com")
    assert api.post("/api/account/delete", {"password": "wrong-password-xx", "confirm": "DELETE"}).status_code == 400
    assert api.post("/api/account/delete", {"password": PASSWORD, "confirm": "DELETE"}).status_code == 204
    with session_factory()() as db:
        assert db.scalar(select(User).where(User.email == user["email"])) is None
        assert db.scalars(select(UserSession)).all() == []
    assert make_api().login(user["email"]).status_code == 401
