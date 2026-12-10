# Security

Target: OWASP ASVS 4.0 Level 2 as a design and verification guide. Status below reflects what is
implemented **and covered by automated tests** in this repository.

## Controls

| Area | Implementation | Tests |
|---|---|---|
| Password storage | Argon2id (argon2-cffi), per-hash salt, transparent re-hash on parameter change; 12–128 chars, common-password deny-list | `test_auth.py::test_password_is_hashed_with_argon2id`, `test_password_policy` |
| Sessions | 256-bit random token in `HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-` cookie; only SHA-256 stored server-side; 30-min idle + 12-h absolute expiry; rotated on login, password change and reset; revoked on logout | `test_session_cookie_flags`, `test_idle_session_expires`, `test_absolute_session_expiry`, `test_logout_revokes_session_server_side`, `test_login_issues_new_session_id` |
| Enumeration | Generic login and reset responses; dummy Argon2 verification for unknown users | `test_login_errors_are_generic`, `test_reset_request_is_generic_for_unknown_accounts` |
| Rate limiting | Login (per IP and per account failures), registration, reset request/confirm, password change, account deletion, booking creation | `test_login_rate_limit`, `test_registration_rate_limit`, `test_reset_request_rate_limited` |
| Password reset | 256-bit single-use token, SHA-256 stored, 15-min expiry, older tokens invalidated, all sessions revoked; token travels in the URL fragment | `test_password_reset_flow_is_single_use_and_revokes_sessions`, `test_password_reset_token_expires`, `test_new_reset_request_invalidates_older_tokens` |
| CSRF | Global dependency on every unsafe method: Origin / `Sec-Fetch-Site` check + signed double-submit token HMAC-bound to the session | `test_csrf_and_headers.py` (5 tests) |
| Authorisation | Deny-by-default: an allow-list of public routes; a test enumerates every route in the OpenAPI document and requires 401 for the rest. Bookings are always queried by `(id, user_id from session)` → 404 for others' bookings. Request models forbid unknown fields (no `userId`, `price`, `status` smuggling) | `test_access_control.py` |
| Input validation | Pydantic with constrained types; names restricted to letters/space/`'-.`; IATA/seat-code patterns; LIKE wildcards escaped; ORM-parameterised SQL only | `test_search_rejects_injection_and_bad_input`, `test_autocomplete_treats_wildcards_and_quotes_as_text`, `test_passenger_names_are_validated` |
| Booking integrity | Server-side pricing, seat/cabin/flight validation, row locks + partial unique index, idempotency keys, hold expiry, max 3 pending holds, audit events | `test_bookings.py` (25 tests), `test_concurrency.py` (3 tests) |
| Errors | Generic 500 with request ID; validation errors never echo input | `test_unhandled_errors_do_not_leak_internals`, `test_validation_errors_do_not_echo_input` |
| Request size | 32 KiB body limit (header and streamed) → 413 | `test_request_body_size_limit` |
| API headers | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP `default-src 'none'`, COOP/CORP, `Cache-Control: no-store`, HSTS in production | `test_security_headers_present` |
| Web CSP | Per-request nonce, `strict-dynamic`, no third-party origins, `frame-ancestors 'none'`, `object-src 'none'`; React escapes all output, no `dangerouslySetInnerHTML` | `e2e/site.spec.ts` (CSP test) |
| Frontend secrets | Session token is HttpOnly; CSRF token kept in memory; only seat selections in `sessionStorage` | — |
| Privacy | Name-only passengers; data export; account deletion (cancels bookings, releases seats, cascades personal data); retention table on `/privacy` | `test_profile_update_and_export`, `test_account_deletion_requires_password_and_removes_data` |
| Production guard-rails | App refuses to start in production with the dev secret, non-PostgreSQL DB, DB URL without `sslmode=require/verify-full`, non-HTTPS origins or insecure cookies; docs disabled | `test_production_refuses_unsafe_configuration` |
| Database roles | `airspace_migrator` (DDL) vs `airspace_app` (DML only); Alembic uses `ASO_MIGRATION_DATABASE_URL` | `infra/postgres/roles.sql` |
| Supply chain | Pinned Python deps + lock file; `pip-audit`, `bandit`, `npm audit --omit=dev`, gitleaks in CI | `.github/workflows/ci.yml` |

Scan results at the time of writing: `pip-audit` — no known vulnerabilities; `bandit -ll` — no
medium/high findings; `npm audit --omit=dev` — 0 vulnerabilities (the shadcn CLI, whose transitive
`minimatch` has a moderate ReDoS advisory, is a dev-only dependency).

## Known gaps / required before a real deployment

* **PostgreSQL suite not run locally** in this environment (no PostgreSQL/Docker available); it runs
  in CI via `ASO_TEST_DATABASE_URL`. Treat the concurrency guarantees as verified on SQLite only until
  CI has passed on PostgreSQL.
* **Rate limiter is in-process.** Multiple API instances need a shared store (Redis). Behind the
  Render blueprint the client IP is the right-most `X-Forwarded-For` hop seen by the website,
  forwarded with the proxy secret; it depends on the platform load balancer appending that hop.
* **Single database role on Render.** The free plan provides one database user, so migrations and
  the app share credentials there; `infra/postgres/roles.sql` shows the intended two-role split.
* **Registration reveals whether an e-mail is registered** (409), mitigated by rate limiting; a
  verify-by-e-mail flow would remove this.
* **No e-mail provider**: password reset only works in development (link in logs) or tests; on the
  live demo the request is accepted but no e-mail is sent.
* **No MFA**, no breached-password (HIBP) check, no account lockout notifications.
* **Retention purging** (expired sessions/tokens/old bookings) is documented, not automated.
* **No admin interface** exists (deny-by-default; `role` column reserved). Operational tasks are CLI-only.
* Inline style *attributes* are allowed by CSP (`style-src-attr 'unsafe-inline'`) because React/R3F
  set positional styles; `<style>` and scripts remain nonce-gated.
* HTTPS, HSTS, backups/restore drills, log shipping and error monitoring depend on the hosting
  platform and are not verified here.
* Dynamic testing (DAST) against a deployed environment has not been performed.
