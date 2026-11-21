from .conftest import PASSWORD


def test_state_change_without_csrf_token_is_rejected(api):
    r = api.post("/api/auth/register", {"email": "csrf@example.com", "password": PASSWORD, "fullName": "C"}, csrf=False)
    assert r.status_code == 403


def test_header_must_match_cookie(api):
    api.bootstrap()
    r = api.post("/api/auth/login", {"email": "a@example.com", "password": PASSWORD}, headers={"X-CSRF-Token": "forged.token"})
    assert r.status_code == 403


def test_token_is_bound_to_session(api, make_api):
    """A token minted for one session (e.g. stolen from another tab/user) is useless elsewhere."""
    api.register()
    victim_token = api.csrf
    attacker = make_api()
    attacker.register()
    attacker.http.cookies.set("aso_csrf", victim_token)
    r = attacker.patch("/api/account", {"fullName": "Hijacked"}, headers={"X-CSRF-Token": victim_token})
    assert r.status_code == 403


def test_anonymous_token_stops_working_after_login(api):
    api.bootstrap()
    anon = api.csrf
    api.register()
    assert api.csrf != anon
    r = api.patch("/api/account", {"fullName": "Still Me"}, headers={"X-CSRF-Token": anon})
    assert r.status_code == 403


def test_cross_origin_requests_rejected(api):
    api.bootstrap()
    r = api.post("/api/auth/login", {"email": "a@example.com", "password": PASSWORD}, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    r = api.post("/api/auth/login", {"email": "a@example.com", "password": PASSWORD},
                 headers={"Origin": "", "Sec-Fetch-Site": "cross-site"})
    assert r.status_code == 403


def test_cors_only_allows_trusted_origins(api):
    preflight = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-csrf-token"}
    ok = api.http.options("/api/auth/login", headers={"Origin": "http://localhost:3000", **preflight})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:3000"
    bad = api.http.options("/api/auth/login", headers={"Origin": "https://evil.example", **preflight})
    assert "access-control-allow-origin" not in bad.headers


def test_security_headers_present(api):
    r = api.get("/api/aircraft")
    h = r.headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert h["referrer-policy"] == "no-referrer"
    assert h["cache-control"] == "no-store"
    assert "default-src 'none'" in h["content-security-policy"]
    assert "x-request-id" in h
    assert "strict-transport-security" not in h  # only sent in production (HTTPS)


def test_request_body_size_limit(api):
    api.bootstrap()
    r = api.post("/api/auth/login", {"email": "a@example.com", "password": "x" * 40_000})
    assert r.status_code == 413


def test_unhandled_errors_do_not_leak_internals(api, monkeypatch):
    from app.routers import catalog

    def boom(_code):
        raise RuntimeError("SECRET internal database detail")

    monkeypatch.setattr(catalog, "aircraft_summary", boom)
    r = api.get("/api/aircraft")
    assert r.status_code == 500
    assert "SECRET" not in r.text and "Traceback" not in r.text
    assert r.json()["requestId"]


def test_validation_errors_do_not_echo_input(api):
    api.bootstrap()
    payload = "<img src=x onerror=alert(1)>"
    r = api.post("/api/auth/login", {"email": payload, "password": PASSWORD})
    assert r.status_code == 422
    assert payload not in r.text
    assert r.headers["content-type"].startswith("application/json")
