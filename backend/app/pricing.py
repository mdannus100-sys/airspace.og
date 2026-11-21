"""Server-side, deterministic fictional pricing. The client never supplies prices or totals."""

from __future__ import annotations

import hashlib
from collections.abc import Sequence

from .aircraft import SeatGeometry
from .models import Flight

CURRENCY = "GBP"
CABIN_RATE_PER_KM = {"economy": 0.062, "business": 0.29, "first": 0.56}
CABIN_MINIMUM = {"economy": 139, "business": 890, "first": 1890}
# Illustrative per-passenger, per-segment taxes & charges (pence).
TAXES_MINOR = {"economy": 9_250, "business": 19_150, "first": 19_150}
SEAT_FEES_MINOR = {"extra-legroom": 6_500, "window": 2_500, "aisle": 2_200, "middle": 1_200}


def _unit(*parts: object) -> float:
    digest = hashlib.sha256(":".join(map(str, parts)).encode()).digest()
    return int.from_bytes(digest[:4], "big") / 0xFFFFFFFF


def base_fare_minor(flight: Flight, cabin: str) -> int:
    demand = 0.88 + 0.34 * _unit("fare", flight.flight_number, flight.departure_at.date(), cabin)
    weekday = flight.departure_at.weekday()
    if weekday in (4, 6):  # Friday & Sunday peaks
        demand *= 1.07
    pounds = max(CABIN_MINIMUM[cabin], flight.distance_km * CABIN_RATE_PER_KM[cabin]) * demand
    pounds = max(CABIN_MINIMUM[cabin], int(round(pounds / 5.0)) * 5 - 1)
    return pounds * 100


def taxes_minor(cabin: str) -> int:
    return TAXES_MINOR[cabin]


def seat_fee_minor(seat: SeatGeometry, cabin: str) -> int:
    """Seat selection is complimentary in First and Business."""
    if cabin != "economy" or seat.cabin != "economy":
        return 0
    if "extra-legroom" in seat.features:
        return SEAT_FEES_MINOR["extra-legroom"]
    return SEAT_FEES_MINOR[seat.position]


def price_booking(
    cabin: str,
    passengers: int,
    segments: Sequence[tuple[str, Flight, Sequence[SeatGeometry]]],
) -> dict:
    """Build the authoritative price breakdown for a booking."""
    out_segments = []
    fare_total = taxes_total = seat_total = 0
    for direction, flight, seats in segments:
        fare = base_fare_minor(flight, cabin)
        tax = taxes_minor(cabin)
        seat_lines = [{"code": s.code, "feeMinor": seat_fee_minor(s, cabin)} for s in seats]
        seat_fees = sum(line["feeMinor"] for line in seat_lines)
        out_segments.append(
            {
                "direction": direction,
                "flightId": flight.id,
                "flightNumber": flight.flight_number,
                "farePerPassengerMinor": fare,
                "taxesPerPassengerMinor": tax,
                "passengers": passengers,
                "fareMinor": fare * passengers,
                "taxesMinor": tax * passengers,
                "seatFeesMinor": seat_fees,
                "seats": seat_lines,
            }
        )
        fare_total += fare * passengers
        taxes_total += tax * passengers
        seat_total += seat_fees
    return {
        "currency": CURRENCY,
        "segments": out_segments,
        "fareTotalMinor": fare_total,
        "taxesTotalMinor": taxes_total,
        "seatFeesTotalMinor": seat_total,
        "totalMinor": fare_total + taxes_total + seat_total,
    }
