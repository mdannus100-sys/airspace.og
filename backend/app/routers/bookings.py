"""Bookings: every endpoint is authenticated and scoped to the signed-in user (no IDOR)."""

from __future__ import annotations

import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Response, status
from sqlalchemy.exc import IntegrityError, OperationalError

from ..deps import CurrentUser, DbDep, LimiterDep, SettingsDep, require_user
from ..models import utcnow
from ..schemas import BookingConfirmIn, BookingCreateIn, BookingListOut, BookingOut
from ..serializers import booking_out
from ..services import booking as svc

router = APIRouter(prefix="/api/bookings", tags=["bookings"], dependencies=[Depends(require_user)])
log = logging.getLogger("airspace.bookings")

IdempotencyKeyHeader = Annotated[
    str, Header(alias="Idempotency-Key", min_length=16, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
]
BookingId = Annotated[uuid.UUID, Path()]

SEAT_RACE = "One or more of your seats was just taken by another traveller. Please choose again."


def _fail(db, exc: svc.BookingError):
    db.rollback()
    raise HTTPException(exc.status_code, exc.detail)


@router.post("", response_model=BookingOut, status_code=status.HTTP_201_CREATED)
def create_booking(
    body: BookingCreateIn,
    response: Response,
    user: CurrentUser,
    db: DbDep,
    settings: SettingsDep,
    limiter: LimiterDep,
    idempotency_key: IdempotencyKeyHeader,
) -> BookingOut:
    """Validate, price and hold seats. Prices are computed here — never accepted from the client."""
    limiter.hit("booking-create", str(user.id), limit=30, window=600)
    req_hash = svc.request_hash(body.model_dump(mode="json"))
    try:
        record, replay = svc.begin_idempotent(db, user, "booking.create", idempotency_key, req_hash)
        if replay:
            booking = svc.get_owned_booking(db, user, uuid.UUID(record.resource_id))
            db.rollback()
            response.status_code = record.response_code or status.HTTP_201_CREATED
            response.headers["Idempotent-Replay"] = "true"
            return booking_out(booking)
        booking = svc.create_hold(db, user, body, settings)
        record.resource_id = str(booking.id)
        record.response_code = status.HTTP_201_CREATED
        db.commit()
    except svc.BookingError as exc:
        _fail(db, exc)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, SEAT_RACE) from None
    except OperationalError:
        db.rollback()
        log.warning("booking create contention user=%s", user.id)
        raise HTTPException(status.HTTP_409_CONFLICT, SEAT_RACE) from None
    log.info("booking hold created ref=%s user=%s", booking.reference, user.id)
    return booking_out(svc.get_owned_booking(db, user, booking.id))


@router.get("", response_model=BookingListOut)
def list_bookings(user: CurrentUser, db: DbDep) -> BookingListOut:
    svc.expire_stale_for_user(db, user, utcnow())
    db.commit()
    return BookingListOut(bookings=[booking_out(b) for b in svc.list_bookings(db, user)])


@router.get("/{booking_id}", response_model=BookingOut)
def get_booking(booking_id: BookingId, user: CurrentUser, db: DbDep) -> BookingOut:
    try:
        booking = svc.get_owned_booking(db, user, booking_id)
    except svc.BookingError as exc:
        _fail(db, exc)
    if svc.expire_if_stale(db, booking, utcnow()):
        db.commit()
    return booking_out(booking)


@router.post("/{booking_id}/confirm", response_model=BookingOut)
def confirm_booking(
    booking_id: BookingId,
    body: BookingConfirmIn,
    response: Response,
    user: CurrentUser,
    db: DbDep,
    idempotency_key: IdempotencyKeyHeader,
) -> BookingOut:
    """Simulated checkout. No payment details are accepted or processed."""
    try:
        booking = svc.get_owned_booking(db, user, booking_id, lock=True)
        if svc.expire_if_stale(db, booking, utcnow()):
            db.commit()
            raise HTTPException(status.HTTP_409_CONFLICT, "Your seat hold has expired. Please select seats again.")
        req_hash = svc.request_hash({"booking": str(booking_id), **body.model_dump(mode="json")})
        record, replay = svc.begin_idempotent(db, user, "booking.confirm", idempotency_key, req_hash)
        if replay:
            response.headers["Idempotent-Replay"] = "true"
            db.rollback()
            return booking_out(svc.get_owned_booking(db, user, booking_id))
        svc.confirm(db, booking)
        record.resource_id = str(booking.id)
        record.response_code = status.HTTP_200_OK
        db.commit()
    except svc.BookingError as exc:
        _fail(db, exc)
    log.info("booking confirmed ref=%s user=%s", booking.reference, user.id)
    return booking_out(svc.get_owned_booking(db, user, booking_id))


@router.post("/{booking_id}/cancel", response_model=BookingOut)
def cancel_booking(booking_id: BookingId, user: CurrentUser, db: DbDep) -> BookingOut:
    try:
        booking = svc.get_owned_booking(db, user, booking_id, lock=True)
        svc.cancel(db, booking)
        db.commit()
    except svc.BookingError as exc:
        _fail(db, exc)
    log.info("booking cancelled ref=%s user=%s", booking.reference, user.id)
    return booking_out(svc.get_owned_booking(db, user, booking_id))
