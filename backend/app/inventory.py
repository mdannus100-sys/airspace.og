"""Seat inventory: lazily materialised fictional occupancy and availability queries."""

from __future__ import annotations

import hashlib
from collections.abc import Iterable
from datetime import datetime

from sqlalchemy import and_, insert, or_, select, update
from sqlalchemy.orm import Session

from .aircraft import layout_for
from .models import Flight, SeatAssignment

OCCUPANCY = {"economy": (0.34, 0.62), "business": (0.28, 0.55), "first": (0.12, 0.4)}


def _unit(*parts: object) -> float:
    digest = hashlib.sha256(":".join(map(str, parts)).encode()).digest()
    return int.from_bytes(digest[:4], "big") / 0xFFFFFFFF


def lock_flights(db: Session, flight_ids: Iterable[int]) -> list[Flight]:
    """Row-lock flights in ascending id order (consistent ordering avoids deadlocks on PostgreSQL)."""
    ids = sorted(set(flight_ids))
    stmt = (
        select(Flight)
        .where(Flight.id.in_(ids))
        .order_by(Flight.id)
        .with_for_update(of=Flight)
        .execution_options(populate_existing=True)
    )
    return list(db.scalars(stmt).unique().all())


def ensure_inventory(db: Session, flight: Flight) -> None:
    """Create the fictional 'already sold' seats for a flight exactly once."""
    if flight.inventory_initialized:
        return
    already = db.execute(
        select(Flight.inventory_initialized).where(Flight.id == flight.id).with_for_update()
    ).scalar_one()
    if already:
        flight.inventory_initialized = True
        return
    layout = layout_for(flight.aircraft_code)
    rows = []
    for seat in layout.seats:
        low, high = OCCUPANCY[seat.cabin]
        rate = low + (high - low) * _unit("rate", flight.id, seat.cabin)
        if _unit("seat", flight.id, seat.code) < rate:
            rows.append({"flight_id": flight.id, "seat_code": seat.code, "status": "blocked", "active": True, "fee_minor": 0})
    if rows:
        db.execute(insert(SeatAssignment), rows)
    flight.inventory_initialized = True
    db.flush()


def _taken_clause(now: datetime):
    return and_(
        SeatAssignment.active.is_(True),
        or_(SeatAssignment.status != "held", SeatAssignment.hold_expires_at > now),
    )


def taken_seats(db: Session, flight_id: int, now: datetime) -> set[str]:
    stmt = select(SeatAssignment.seat_code).where(SeatAssignment.flight_id == flight_id, _taken_clause(now))
    return set(db.scalars(stmt).all())


def release_expired_holds(db: Session, flight_id: int, seat_codes: Iterable[str], now: datetime) -> None:
    db.execute(
        update(SeatAssignment)
        .where(
            SeatAssignment.flight_id == flight_id,
            SeatAssignment.seat_code.in_(list(seat_codes)),
            SeatAssignment.active.is_(True),
            SeatAssignment.status == "held",
            SeatAssignment.hold_expires_at <= now,
        )
        .values(active=False, status="expired", released_at=now)
        .execution_options(synchronize_session=False)
    )


def seats_available(db: Session, flight: Flight, cabin: str, now: datetime) -> int:
    layout = layout_for(flight.aircraft_code)
    cabin_codes = {s.code for s in layout.seats if s.cabin == cabin}
    return len(cabin_codes - taken_seats(db, flight.id, now))
