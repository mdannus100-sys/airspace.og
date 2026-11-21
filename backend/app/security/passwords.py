"""Argon2id password hashing and password policy (OWASP ASVS V2.1 / V2.4)."""

from __future__ import annotations

import threading

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from ..config import Settings

_hasher: PasswordHasher = PasswordHasher(type=Type.ID)
_dummy_hash: str | None = None
_lock = threading.Lock()

MIN_LENGTH = 12
MAX_LENGTH = 128

# A small deny-list of the most common passwords that satisfy the length rule. Production deployments
# should additionally check a breached-password corpus (e.g. k-anonymity range queries).
COMMON_PASSWORDS = frozenset(
    {
        "password1234", "password12345", "password123!", "123456789012", "qwertyuiop12",
        "qwertyuiopas", "iloveyou1234", "letmein12345", "welcome12345", "administrator",
        "passwordpassword", "aaaaaaaaaaaa", "111111111111", "abcdefghijkl", "changeme1234",
        "football1234", "monkey123456", "airspace1234", "airspaceog12", "trustno1trustno1",
    }
)


def configure(settings: Settings) -> None:
    global _hasher, _dummy_hash
    with _lock:
        _hasher = PasswordHasher(
            time_cost=settings.argon2_time_cost,
            memory_cost=settings.argon2_memory_kib,
            parallelism=settings.argon2_parallelism,
            hash_len=32,
            salt_len=16,
            type=Type.ID,
        )
        _dummy_hash = None


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return _hasher.check_needs_rehash(password_hash)
    except InvalidHashError:
        return True


def dummy_verify(password: str) -> None:
    """Spend the same effort as a real verification so unknown e-mails are not detectable by timing."""
    global _dummy_hash
    if _dummy_hash is None:
        _dummy_hash = _hasher.hash("dummy-password-for-timing-equalisation")
    verify_password(_dummy_hash, password)


def password_problems(password: str, email: str | None = None) -> list[str]:
    problems: list[str] = []
    if len(password) < MIN_LENGTH:
        problems.append(f"Password must be at least {MIN_LENGTH} characters.")
    if len(password) > MAX_LENGTH:
        problems.append(f"Password must be at most {MAX_LENGTH} characters.")
    lowered = password.lower()
    if lowered in COMMON_PASSWORDS or len(set(password)) < 4:
        problems.append("Password is too common or predictable.")
    if email and lowered == email.lower():
        problems.append("Password must not be your e-mail address.")
    return problems
