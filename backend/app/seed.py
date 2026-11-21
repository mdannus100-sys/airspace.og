"""Seed reference data and a fictional flight schedule.

Usage::

    python -m app.seed            # seed if the database is empty
    python -m app.seed --reset    # wipe schedule + bookings and regenerate from today
"""

from __future__ import annotations

import argparse
import datetime as dt
import logging
import math
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session

from .aircraft import AIRCRAFT
from .models import (
    AircraftType,
    Airport,
    Booking,
    BookingEvent,
    Flight,
    IdempotencyKey,
    SeatAssignment,
)
from .seed_data import AIRPORTS, ROUTES

log = logging.getLogger("airspace.seed")


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> int:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return int(round(2 * r * math.asin(math.sqrt(a))))


def block_minutes(distance_km: int, lon_from: float, lon_to: float) -> int:
    delta = (lon_to - lon_from + 540) % 360 - 180
    wind = 0.95 if delta > 0 else 1.06  # jet-stream assisted eastbound, slower westbound
    minutes = (distance_km / 860.0) * 60 * wind + 32
    return int(5 * round(minutes / 5))


def seed_reference(db: Session) -> None:
    existing = set(db.scalars(select(Airport.iata)).all())
    rows = [
        dict(iata=i, name=n, city=c, country=co, latitude=la, longitude=lo, timezone=tz)
        for i, n, c, co, la, lo, tz in AIRPORTS
        if i not in existing
    ]
    if rows:
        db.execute(insert(Airport), rows)
    existing_ac = set(db.scalars(select(AircraftType.code)).all())
    ac_rows = [dict(code=s.code, name=s.name, manufacturer=s.manufacturer) for s in AIRCRAFT.values() if s.code not in existing_ac]
    if ac_rows:
        db.execute(insert(AircraftType), ac_rows)


def generate_flights(start: dt.date, days: int) -> list[dict]:
    airports = {a[0]: a for a in AIRPORTS}
    rows: list[dict] = []
    for idx, (a, b, aircraft, out_times, ret_times, weekdays) in enumerate(ROUTES):
        _, _, _, _, lat_a, lon_a, tz_a = airports[a]
        _, _, _, _, lat_b, lon_b, tz_b = airports[b]
        distance = haversine_km(lat_a, lon_a, lat_b, lon_b)
        legs = [
            (a, b, tz_a, out_times, block_minutes(distance, lon_a, lon_b), 1),
            (b, a, tz_b, ret_times, block_minutes(distance, lon_b, lon_a), 2),
        ]
        for origin, dest, tz, times, minutes, parity in legs:
            for k, hhmm in enumerate(times):
                number = f"AO{100 + idx * 4 + k * 2 + parity}"
                hour, minute = map(int, hhmm.split(":"))
                for day in range(days):
                    local_date = start + dt.timedelta(days=day)
                    if local_date.weekday() not in weekdays:
                        continue
                    dep_local = dt.datetime.combine(local_date, dt.time(hour, minute), tzinfo=ZoneInfo(tz))
                    dep = dep_local.astimezone(dt.UTC)
                    rows.append(
                        dict(
                            flight_number=number,
                            origin=origin,
                            destination=dest,
                            departure_at=dep,
                            arrival_at=dep + dt.timedelta(minutes=minutes),
                            aircraft_code=aircraft,
                            distance_km=distance,
                            status="scheduled",
                            inventory_initialized=False,
                        )
                    )
    return rows


def seed(db: Session, *, start: dt.date | None = None, days: int = 120, reset: bool = False) -> int:
    if reset:
        for model in (IdempotencyKey, BookingEvent, SeatAssignment, Booking, Flight):
            db.execute(delete(model))
    seed_reference(db)
    if db.scalar(select(func.count(Flight.id))) and not reset:
        db.commit()
        return 0
    rows = generate_flights(start or dt.date.today(), days)
    for i in range(0, len(rows), 2000):
        db.execute(insert(Flight), rows[i : i + 2000])
    db.commit()
    log.info("seeded %d flights", len(rows))
    return len(rows)


def main() -> None:  # pragma: no cover - CLI
    from .config import get_settings
    from .db import init_engine, session_factory

    parser = argparse.ArgumentParser(description="Seed the airspace.og demo database")
    parser.add_argument("--reset", action="store_true", help="delete the schedule and all bookings first")
    parser.add_argument("--days", type=int, default=None)
    args = parser.parse_args()
    settings = get_settings()
    if settings.environment == "production" and args.reset:
        raise SystemExit("Refusing to reset a production database.")
    logging.basicConfig(level=logging.INFO)
    init_engine(settings.migration_database_url or settings.database_url)
    with session_factory()() as db:
        count = seed(db, days=args.days or settings.seed_days, reset=args.reset)
    print(f"Seeded {count} flights." if count else "Database already seeded.")


if __name__ == "__main__":  # pragma: no cover
    main()
