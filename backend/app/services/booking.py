"""Booking lifecycle: hold → confirm → cancel, with server-side validation, pricing and audit events.

Concurrency model
-----------------
* Flights touched by a request are row-locked (``SELECT … FOR UPDATE``) in id order on PostgreSQL;
  SQLite serialises writers with ``BEGIN IMMEDIATE``.
* The partial unique index ``uq_seat_active_per_flight`` is the final guarantee: if two transactions
  race past the availability check, the second insert fails with an IntegrityError → HTTP 409.
"""

from __future__ import annotations

import hashlib
import json
import secrets
import uuid
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..aircraft import layout_for
from ..config import Settings
from ..inventory import ensure_inventory, lock_flights, release_expired_holds, taken_seats
from ..models import (
    Booking,
    BookingEvent,
    BookingSegment,
    Flight,
    IdempotencyKey,
    Passenger,
    SeatAssignment,
    User,
    utcnow,
)
from ..pricing import CURRENCY, price_booking
from ..schemas import BookingCreateIn

REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
MIN_DEPARTURE_LEAD = timedelta(hours=1)
MIN_CONNECTION = timedelta(hours=2)


class BookingError(Exception):
    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


# ------------------------------------------------------------------------------------------ helpers


def request_hash(payload: dict) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def audit(db: Session, booking: Booking, event_type: str, from_status: str | None, to_status: str, **details) -> None:
    db.add(
        BookingEvent(
            booking_id=booking.id,
            booking_reference=booking.reference,
            user_id=booking.user_id,
            event_type=event_type,
            from_status=from_status,
            to_status=to_status,
            details=details,
        )
    )


def _new_reference(db: Session) -> str:
    for _ in range(10):
        ref = "".join(secrets.choice(REFERENCE_ALPHABET) for _ in range(6))
        if db.scalar(select(Booking.id).where(Booking.reference == ref)) is None:
            return ref
    raise BookingError(503, "Could not allocate a booking reference. Please retry.")  # pragma: no cover


def _owned_booking_query(user: User, booking_id: uuid.UUID):
    return (
        select(Booking)
        .where(Booking.id == booking_id, Booking.user_id == user.id)
        .options(
            selectinload(Booking.segments).joinedload(BookingSegment.flight),
            selectinload(Booking.passengers),
            selectinload(Booking.seat_assignments),
        )
    )


def get_owned_booking(db: Session, user: User, booking_id: uuid.UUID, *, lock: bool = False) -> Booking:
    """Return the booking only if it belongs to ``user``. Never reveals other users' bookings (404)."""
    stmt = _owned_booking_query(user, booking_id)
    if lock:
        stmt = stmt.with_for_update(of=Booking)
    booking = db.scalars(stmt).unique().one_or_none()
    if booking is None:
        raise BookingError(404, "Booking not found.")
    return booking


def _release(booking: Booking, now: datetime, status: str) -> None:
    for a in booking.seat_assignments:
        if a.active:
            a.active = False
            a.status = status
            a.released_at = now


def expire_if_stale(db: Session, booking: Booking, now: datetime) -> bool:
    if booking.status == "pending" and booking.hold_expires_at is not None and booking.hold_expires_at <= now:
        _release(booking, now, "expired")
        booking.status = "expired"
        booking.hold_expires_at = None
        audit(db, booking, "hold_expired", "pending", "expired")
        return True
    return False


def expire_stale_for_user(db: Session, user: User, now: datetime) -> None:
    stale = db.scalars(
        select(Booking)
        .where(Booking.user_id == user.id, Booking.status == "pending", Booking.hold_expires_at <= now)
        .options(selectinload(Booking.seat_assignments))
    ).all()
    for b in stale:
        expire_if_stale(db, b, now)


# ------------------------------------------------------------------------------------------ idempotency


def begin_idempotent(
    db: Session, user: User, scope: str, key: str, req_hash: str
) -> tuple[IdempotencyKey, bool]:
    """Returns ``(record, is_replay)``. A replay means the original request already completed."""

    def lookup() -> IdempotencyKey | None:
        return db.scalar(
            select(IdempotencyKey).where(
                IdempotencyKey.user_id == user.id, IdempotencyKey.scope == scope, IdempotencyKey.key == key
            )
        )

    def check(existing: IdempotencyKey) -> tuple[IdempotencyKey, bool]:
        if existing.request_hash != req_hash:
            raise BookingError(422, "This Idempotency-Key was already used for a different request.")
        if existing.response_code is None:
            raise BookingError(409, "An identical request is already being processed.")
        return existing, True

    existing = lookup()
    if existing is not None:
        return check(existing)
    record = IdempotencyKey(user_id=user.id, scope=scope, key=key, request_hash=req_hash)
    try:
        with db.begin_nested():  # SAVEPOINT: a duplicate key must not abort the outer transaction
            db.add(record)
            db.flush()
    except IntegrityError:
        existing = lookup()
        if existing is None:  # pragma: no cover - defensive
            raise BookingError(409, "An identical request is already being processed.") from None
        return check(existing)
    return record, False


# ------------------------------------------------------------------------------------------ hold


def create_hold(db: Session, user: User, payload: BookingCreateIn, settings: Settings) -> Booking:
    now = utcnow()
    segments_in = sorted(payload.segments, key=lambda s: 0 if s.direction == "outbound" else 1)
    directions = [s.direction for s in segments_in]
    if payload.trip_type == "oneway" and directions != ["outbound"]:
        raise BookingError(422, "A one-way booking must contain exactly one outbound segment.")
    if payload.trip_type == "return" and directions != ["outbound", "return"]:
        raise BookingError(422, "A return booking must contain one outbound and one return segment.")

    pax = len(payload.passengers)
    pending = db.scalar(
        select(func.count(Booking.id)).where(
            Booking.user_id == user.id, Booking.status == "pending", Booking.hold_expires_at > now
        )
    )
    if pending >= settings.max_pending_bookings:
        raise BookingError(409, "You have too many unfinished bookings. Complete or cancel one first.")

    flights = {f.id: f for f in lock_flights(db, [s.flight_id for s in segments_in])}
    resolved: list[tuple[str, Flight, list]] = []
    for seg in segments_in:
        flight = flights.get(seg.flight_id)
        if flight is None or flight.status != "scheduled":
            raise BookingError(422, "One of the selected flights is not available.")
        if flight.departure_at <= now + MIN_DEPARTURE_LEAD:
            raise BookingError(422, f"Flight {flight.flight_number} is no longer open for booking.")
        layout = layout_for(flight.aircraft_code)
        if payload.cabin not in layout.cabins():
            raise BookingError(422, f"{payload.cabin.title()} is not offered on {flight.flight_number}.")
        if len(seg.seats) != pax:
            raise BookingError(422, "Select exactly one seat per passenger on every flight.")
        if len(set(seg.seats)) != len(seg.seats):
            raise BookingError(422, "Each passenger needs a different seat.")
        geos = []
        for code in seg.seats:
            geo = layout.seats_by_code.get(code)
            if geo is None or geo.cabin != payload.cabin:
                raise BookingError(422, f"Seat {code} is not a {payload.cabin} seat on {flight.flight_number}.")
            geos.append(geo)
        resolved.append((seg.direction, flight, geos))

    if len(resolved) == 2:
        out, ret = resolved[0][1], resolved[1][1]
        if ret.origin != out.destination or ret.destination != out.origin:
            raise BookingError(422, "The return flight must reverse the outbound route.")
        if ret.departure_at < out.arrival_at + MIN_CONNECTION:
            raise BookingError(422, "The return flight departs too soon after the outbound arrival.")

    for _, flight, geos in resolved:
        ensure_inventory(db, flight)
        codes = [g.code for g in geos]
        release_expired_holds(db, flight.id, codes, now)
        unavailable = sorted(taken_seats(db, flight.id, now) & set(codes))
        if unavailable:
            raise BookingError(409, f"Seat(s) {', '.join(unavailable)} on {flight.flight_number} are no longer available.")

    breakdown = price_booking(payload.cabin, pax, resolved)
    hold_until = now + timedelta(minutes=settings.hold_minutes)
    booking = Booking(
        id=uuid.uuid4(),
        reference=_new_reference(db),
        user_id=user.id,
        status="pending",
        trip_type=payload.trip_type,
        cabin=payload.cabin,
        passenger_count=pax,
        currency=CURRENCY,
        total_minor=breakdown["totalMinor"],
        price_breakdown=breakdown,
        hold_expires_at=hold_until,
        created_at=now,
    )
    passengers = [
        Passenger(position=i + 1, first_name=p.first_name, last_name=p.last_name) for i, p in enumerate(payload.passengers)
    ]
    booking.passengers = passengers
    booking.segments = [
        BookingSegment(flight_id=flight.id, direction=direction, sequence=i + 1)
        for i, (direction, flight, _) in enumerate(resolved)
    ]
    fee_lookup = {
        (seg["flightId"], line["code"]): line["feeMinor"] for seg in breakdown["segments"] for line in seg["seats"]
    }
    booking.seat_assignments = [
        SeatAssignment(
            flight_id=flight.id,
            seat_code=geo.code,
            passenger=passengers[i],
            status="held",
            active=True,
            fee_minor=fee_lookup[(flight.id, geo.code)],
            hold_expires_at=hold_until,
        )
        for _, flight, geos in resolved
        for i, geo in enumerate(geos)
    ]
    db.add(booking)
    db.flush()  # IntegrityError here means another transaction won a race for one of the seats.
    audit(db, booking, "hold_created", None, "pending", totalMinor=booking.total_minor, seats=len(booking.seat_assignments))
    return booking


# ------------------------------------------------------------------------------------------ confirm / cancel


def confirm(db: Session, booking: Booking) -> Booking:
    now = utcnow()
    if booking.status == "confirmed":
        return booking
    if booking.status != "pending":
        raise BookingError(409, "This booking can no longer be confirmed.")
    held = [a for a in booking.seat_assignments if a.active and a.status == "held"]
    if len(held) != booking.passenger_count * len(booking.segments):
        raise BookingError(409, "Your seat hold has expired. Please select seats again.")
    for a in held:
        a.status = "confirmed"
        a.hold_expires_at = None
    booking.status = "confirmed"
    booking.confirmed_at = now
    booking.hold_expires_at = None
    audit(db, booking, "confirmed", "pending", "confirmed", payment="simulated")
    return booking


def cancel(db: Session, booking: Booking) -> Booking:
    now = utcnow()
    if booking.status not in ("pending", "confirmed"):
        raise BookingError(409, "This booking cannot be cancelled.")
    if any(seg.flight.departure_at <= now for seg in booking.segments):
        raise BookingError(409, "Bookings cannot be cancelled after departure.")
    previous = booking.status
    _release(booking, now, "released")
    booking.status = "cancelled"
    booking.cancelled_at = now
    booking.hold_expires_at = None
    audit(db, booking, "cancelled", previous, "cancelled", refund="simulated")
    return booking


def list_bookings(db: Session, user: User) -> list[Booking]:
    return list(
        db.scalars(
            select(Booking)
            .where(Booking.user_id == user.id)
            .order_by(Booking.created_at.desc())
            .options(
                selectinload(Booking.segments).joinedload(BookingSegment.flight),
                selectinload(Booking.passengers),
                selectinload(Booking.seat_assignments),
            )
        )
        .unique()
        .all()
    )
