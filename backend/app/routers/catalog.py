"""Public catalogue endpoints: airports, aircraft, flight search and seat maps."""

from __future__ import annotations

import datetime as dt
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Path, Query, status
from sqlalchemy import func, or_, select

from ..aircraft import AIRCRAFT, PRODUCTS, layout_for
from ..deps import DbDep
from ..inventory import ensure_inventory, seats_available, taken_seats
from ..models import Airport, Flight, utcnow
from ..pricing import CURRENCY, base_fare_minor, seat_fee_minor, taxes_minor
from ..schemas import (
    AircraftLayoutOut,
    AircraftSummaryOut,
    AirportOut,
    Cabin,
    CabinOfferOut,
    FlightOfferOut,
    SearchOut,
    SeatMapOut,
    SeatOut,
)
from ..serializers import aircraft_detail, aircraft_layout, aircraft_summary, airport_out, flight_out

router = APIRouter(prefix="/api", tags=["catalogue"])

IataQuery = Annotated[str, Query(pattern=r"^[A-Za-z]{3}$")]


@router.get("/airports", response_model=list[AirportOut])
def search_airports(db: DbDep, q: Annotated[str, Query(max_length=60)] = "") -> list[AirportOut]:
    served = select(Flight.origin).distinct()
    stmt = select(Airport).where(Airport.iata.in_(served))
    term = q.strip().lower()
    if term:
        # Parameterised LIKE; escape wildcard characters supplied by the user.
        escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        like = f"%{escaped}%"
        stmt = stmt.where(
            or_(
                func.lower(Airport.iata).like(f"{escaped}%", escape="\\"),
                func.lower(Airport.city).like(like, escape="\\"),
                func.lower(Airport.name).like(like, escape="\\"),
                func.lower(Airport.country).like(like, escape="\\"),
            )
        )
    airports = db.scalars(stmt.order_by(Airport.city)).all()
    if term:
        airports = sorted(airports, key=lambda a: (a.iata.lower() != term, not a.city.lower().startswith(term), a.city))
    return [airport_out(a) for a in airports[:10]]


@router.get("/airports/{iata}/destinations", response_model=list[AirportOut])
def destinations(db: DbDep, iata: Annotated[str, Path(pattern=r"^[A-Za-z]{3}$")]) -> list[AirportOut]:
    dest = select(Flight.destination).where(Flight.origin == iata.upper()).distinct()
    return [airport_out(a) for a in db.scalars(select(Airport).where(Airport.iata.in_(dest)).order_by(Airport.city))]


@router.get("/aircraft", response_model=list[AircraftSummaryOut])
def list_aircraft() -> list[AircraftSummaryOut]:
    return [aircraft_summary(code) for code in AIRCRAFT]


@router.get("/aircraft/{code}", response_model=AircraftLayoutOut)
def get_aircraft(code: Annotated[str, Path(pattern=r"^[A-Z0-9]{4}$")]) -> AircraftLayoutOut:
    if code not in AIRCRAFT:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Aircraft not found.")
    return aircraft_layout(code)


def _offers(db, flight: Flight, passengers: int, cabin: str | None, now) -> list[CabinOfferOut]:
    layout = layout_for(flight.aircraft_code)
    ensure_inventory(db, flight)
    offers = []
    for c in layout.cabins():
        if cabin and c != cabin:
            continue
        available = seats_available(db, flight, c, now)
        if available < passengers:
            continue
        product = next(s.product for s in layout.spec.sections if s.cabin == c)
        offers.append(
            CabinOfferOut(
                cabin=c,
                fare_minor=base_fare_minor(flight, c),
                taxes_minor=taxes_minor(c),
                seats_available=available,
                product_name=PRODUCTS[product].name,
            )
        )
    return offers


@router.get("/flights/search", response_model=SearchOut)
def search_flights(
    db: DbDep,
    origin: IataQuery,
    destination: IataQuery,
    date: dt.date,
    passengers: Annotated[int, Query(ge=1, le=9)] = 1,
    cabin: Cabin | None = None,
) -> SearchOut:
    origin, destination = origin.upper(), destination.upper()
    if origin == destination:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Origin and destination must differ.")
    orig = db.get(Airport, origin)
    dest = db.get(Airport, destination)
    if orig is None or dest is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown airport.")
    tz = ZoneInfo(orig.timezone)
    start = dt.datetime.combine(date, dt.time.min, tzinfo=tz).astimezone(dt.UTC)
    end = start + dt.timedelta(days=1)
    now = utcnow()
    flights = db.scalars(
        select(Flight)
        .where(
            Flight.origin == origin,
            Flight.destination == destination,
            Flight.departure_at >= max(start, now + dt.timedelta(hours=1)),
            Flight.departure_at < end,
            Flight.status == "scheduled",
        )
        .order_by(Flight.departure_at)
    ).unique().all()
    offers = []
    for f in flights:
        cabins = _offers(db, f, passengers, cabin, now)
        if cabins:
            offers.append(FlightOfferOut(**flight_out(f).model_dump(), cabins=cabins))
    db.commit()  # persists lazily-initialised inventory
    return SearchOut(
        origin=airport_out(orig),
        destination=airport_out(dest),
        date=date,
        passengers=passengers,
        cabin=cabin,
        currency=CURRENCY,
        offers=offers,
    )


@router.get("/flights/{flight_id}/seatmap", response_model=SeatMapOut)
def seat_map(
    db: DbDep, flight_id: Annotated[int, Path(gt=0, lt=2**31)], cabin: Cabin | None = None
) -> SeatMapOut:
    flight = db.get(Flight, flight_id)
    if flight is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flight not found.")
    ensure_inventory(db, flight)
    db.commit()
    now = utcnow()
    taken = taken_seats(db, flight.id, now)
    layout = layout_for(flight.aircraft_code)
    seats = [
        SeatOut(
            code=s.code,
            row=s.row,
            letter=s.letter,
            cabin=s.cabin,
            deck=s.deck,
            section=s.section,
            x=s.x,
            station=s.station,
            position=s.position,
            features=list(s.features),
            status="occupied" if s.code in taken else "available",
            fee_minor=seat_fee_minor(s, cabin or s.cabin),
        )
        for s in layout.seats
    ]
    return SeatMapOut(flight=flight_out(flight), aircraft=aircraft_detail(flight.aircraft_code), currency=CURRENCY, seats=seats)
