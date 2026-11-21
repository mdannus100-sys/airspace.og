"""Random tokens, token hashing and signed (session-bound) CSRF tokens."""

from __future__ import annotations

import hashlib
import hmac
import secrets


def new_token() -> str:
    """256 bits from the OS CSPRNG, URL-safe."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _csrf_signature(secret: str, binding: str, nonce: str) -> str:
    return hmac.new(secret.encode(), f"csrf:{binding}:{nonce}".encode(), hashlib.sha256).hexdigest()


def issue_csrf_token(secret: str, binding: str) -> str:
    """Signed double-submit token (OWASP CSRF cheat sheet), bound to the session (or ``anon``)."""
    nonce = secrets.token_urlsafe(18)
    return f"{nonce}.{_csrf_signature(secret, binding, nonce)}"


def verify_csrf_token(secret: str, binding: str, token: str) -> bool:
    nonce, sep, signature = token.partition(".")
    if not sep or not nonce or len(signature) != 64:
        return False
    return hmac.compare_digest(signature, _csrf_signature(secret, binding, nonce))
