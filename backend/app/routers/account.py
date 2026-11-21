"""Profile management, password change, data export and account deletion (UK GDPR rights)."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Response, status

from ..deps import ContextDep, CurrentUser, DbDep, LimiterDep, SettingsDep, require_user
from ..models import utcnow
from ..schemas import AccountDeleteIn, PasswordChangeIn, ProfileUpdateIn, SessionOut, UserOut
from ..security.passwords import hash_password, password_problems, verify_password
from ..security.sessions import clear_session_cookie, create_session, revoke_all_sessions, set_session_cookie
from ..serializers import booking_out
from ..services import booking as booking_service
from .auth import session_payload

router = APIRouter(prefix="/api/account", tags=["account"], dependencies=[Depends(require_user)])
log = logging.getLogger("airspace.account")


@router.get("", response_model=UserOut)
def get_profile(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.patch("", response_model=UserOut)
def update_profile(body: ProfileUpdateIn, user: CurrentUser, db: DbDep) -> UserOut:
    user.full_name = body.full_name
    db.commit()
    return UserOut.model_validate(user)


@router.post("/password", response_model=SessionOut)
def change_password(
    body: PasswordChangeIn, response: Response, user: CurrentUser, ctx: ContextDep, db: DbDep,
    settings: SettingsDep, limiter: LimiterDep,
) -> SessionOut:
    limiter.hit("password-change", str(user.id), limit=5, window=900)
    if not verify_password(user.password_hash, body.current_password):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your current password is incorrect.")
    problems = password_problems(body.new_password, user.email)
    if problems:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, " ".join(problems))
    user.password_hash = hash_password(body.new_password)
    user.password_changed_at = utcnow()
    revoke_all_sessions(db, user.id)  # every session, including this one, is rotated
    token, record = create_session(db, user, settings)
    db.commit()
    set_session_cookie(response, token, settings)
    log.info("password changed user=%s", user.id)
    return session_payload(response, settings, record.id, user)


@router.get("/data")
def export_data(user: CurrentUser, db: DbDep) -> dict:
    """Right of access / portability: everything we hold about the signed-in user."""
    bookings = booking_service.list_bookings(db, user)
    return {
        "profile": UserOut.model_validate(user).model_dump(by_alias=True, mode="json"),
        "bookings": [booking_out(b).model_dump(by_alias=True, mode="json") for b in bookings],
        "notes": "airspace.og is a demonstration. No payment card or passport data is ever collected.",
    }


@router.post("/delete", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(
    body: AccountDeleteIn, response: Response, user: CurrentUser, db: DbDep, settings: SettingsDep, limiter: LimiterDep
) -> Response:
    limiter.hit("account-delete", str(user.id), limit=5, window=900)
    if not verify_password(user.password_hash, body.password):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your password is incorrect.")
    for b in booking_service.list_bookings(db, user):
        if b.status in ("pending", "confirmed"):
            try:
                booking_service.cancel(db, b)
            except booking_service.BookingError:
                pass  # departed bookings are simply deleted with the account
    user_id = user.id
    db.flush()
    db.delete(user)
    db.commit()
    log.info("account deleted user=%s", user_id)
    resp = Response(status_code=status.HTTP_204_NO_CONTENT)
    clear_session_cookie(resp, settings)
    return resp
