"""Convert ORM rows and aircraft specs into API schemas."""

from __future__ import annotations

from dataclasses import asdict
from datetime import datetime
from zoneinfo import ZoneInfo

from .aircraft import PRODUCTS, AircraftLayout, layout_for
from .models import Airport, Booking, Flight, utcnow
from .schemas import (
    AircraftDetailOut,
    AircraftLayoutOut,
    AircraftSummaryOut,
    AirportOut,
    BookingOut,
    DeckOut,
    DoorOut,
    FlightOut,
    PassengerOut,
    ProductOut,
    SectionOut,
    SeatLayoutOut,
    SegmentOut,
    SegmentSeatOut,
)


def airport_out(a: Airport) -> AirportOut:
    return AirportOut(iata=a.iata, name=a.name, city=a.city, country=a.country, timezone=a.timezone)


def _local(ts: datetime, tz: str) -> str:
    return ts.astimezone(ZoneInfo(tz)).strftime("%Y-%m-%dT%H:%M")


def flight_out(f: Flight) -> FlightOut:
    return FlightOut(
        id=f.id,
        flight_number=f.flight_number,
        origin=airport_out(f.origin_airport),
        destination=airport_out(f.destination_airport),
        departure_at=f.departure_at,
        arrival_at=f.arrival_at,
        departure_local=_local(f.departure_at, f.origin_airport.timezone),
        arrival_local=_local(f.arrival_at, f.destination_airport.timezone),
        duration_minutes=int((f.arrival_at - f.departure_at).total_seconds() // 60),
        distance_km=f.distance_km,
        aircraft_code=f.aircraft_code,
        aircraft_name=layout_for(f.aircraft_code).spec.name,
    )


def _summary_kwargs(layout: AircraftLayout) -> dict:
    spec = layout.spec
    return dict(
        code=spec.code,
        name=spec.name,
        manufacturer=spec.manufacturer,
        tagline=spec.tagline,
        description=spec.description,
        cabins=layout.cabins(),
        seat_counts={c: layout.seat_count(c) for c in layout.cabins()},
        length=spec.length,
        wingspan=spec.wingspan,
        height=spec.height,
        cruise_kmh=spec.cruise_kmh,
        range_km=spec.range_km,
        engines=spec.engines,
        highlights=list(spec.highlights),
    )


def aircraft_summary(code: str) -> AircraftSummaryOut:
    return AircraftSummaryOut(**_summary_kwargs(layout_for(code)))


def _detail_kwargs(layout: AircraftLayout) -> dict:
    spec = layout.spec
    used_products = {s.product for s in spec.sections}
    return dict(
        **_summary_kwargs(layout),
        fuselage_width=spec.fuselage_width,
        fuselage_height=spec.fuselage_height,
        floor_offset=spec.floor_offset,
        wing_root_station=spec.wing_root_station,
        wing_sweep_deg=spec.wing_sweep_deg,
        decks=[DeckOut(**asdict(d)) for d in spec.decks],
        doors=[DoorOut(deck=d, station=s) for d, s in spec.doors],
        entry_doors=dict(spec.entry_doors),
        stairs_station=spec.stairs_station,
        products={
            p: ProductOut(
                id=PRODUCTS[p].id,
                name=PRODUCTS[p].name,
                seat_length=PRODUCTS[p].seat_length,
                features=list(PRODUCTS[p].features),
                amenities=list(PRODUCTS[p].amenities),
            )
            for p in sorted(used_products)
        },
        sections=[
            SectionOut(**{**asdict(s), "aisles": list(s.aisles), "groups": list(s.groups)}) for s in layout.sections
        ],
    )


def aircraft_detail(code: str) -> AircraftDetailOut:
    return AircraftDetailOut(**_detail_kwargs(layout_for(code)))


def seat_layout_out(seat) -> SeatLayoutOut:
    return SeatLayoutOut(**{**asdict(seat), "features": list(seat.features)})


def aircraft_layout(code: str) -> AircraftLayoutOut:
    layout = layout_for(code)
    return AircraftLayoutOut(**_detail_kwargs(layout), seats=[seat_layout_out(s) for s in layout.seats])


def booking_out(b: Booking) -> BookingOut:
    now = utcnow()
    position_by_passenger = {p.id: p.position for p in b.passengers}
    segments = []
    for seg in b.segments:
        seats = sorted(
            (
                SegmentSeatOut(
                    passenger_position=position_by_passenger.get(a.passenger_id, 0),
                    seat_code=a.seat_code,
                    fee_minor=a.fee_minor,
                )
                for a in b.seat_assignments
                if a.flight_id == seg.flight_id
                and (a.active or b.status in ("cancelled", "expired"))
            ),
            key=lambda s: s.passenger_position,
        )
        segments.append(SegmentOut(direction=seg.direction, flight=flight_out(seg.flight), seats=seats))
    departed = any(seg.flight.departure_at <= now for seg in b.segments)
    return BookingOut(
        id=b.id,
        reference=b.reference,
        status=b.status,
        trip_type=b.trip_type,
        cabin=b.cabin,
        passenger_count=b.passenger_count,
        currency=b.currency,
        total_minor=b.total_minor,
        price_breakdown=b.price_breakdown,
        hold_expires_at=b.hold_expires_at,
        created_at=b.created_at,
        confirmed_at=b.confirmed_at,
        cancelled_at=b.cancelled_at,
        can_cancel=b.status in ("pending", "confirmed") and not departed,
        segments=segments,
        passengers=[PassengerOut(position=p.position, first_name=p.first_name, last_name=p.last_name) for p in b.passengers],
    )
