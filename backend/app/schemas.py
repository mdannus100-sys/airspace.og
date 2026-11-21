"""Pydantic request/response schemas. Requests forbid unknown fields so clients cannot smuggle prices,
totals, statuses or user IDs into the API."""

from __future__ import annotations

import datetime as dt
import uuid
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, StringConstraints
from pydantic.alias_generators import to_camel

Cabin = Literal["economy", "business", "first"]


class APIModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class RequestModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid", str_strip_whitespace=True
    )


def _person_name(value: str) -> str:
    value = " ".join(value.split())
    if not 1 <= len(value) <= 50:
        raise ValueError("must be between 1 and 50 characters")
    if not any(ch.isalpha() for ch in value) or not all(ch.isalpha() or ch in " '-." for ch in value):
        raise ValueError("may only contain letters, spaces, hyphens, apostrophes and full stops")
    return value


def _full_name(value: str) -> str:
    value = " ".join(value.split())
    if not 1 <= len(value) <= 100:
        raise ValueError("must be between 1 and 100 characters")
    if not any(ch.isalpha() for ch in value) or not all(ch.isalpha() or ch in " '-." for ch in value):
        raise ValueError("may only contain letters, spaces, hyphens, apostrophes and full stops")
    return value


PersonName = Annotated[str, StringConstraints(max_length=100), AfterValidator(_person_name)]
FullName = Annotated[str, StringConstraints(max_length=200), AfterValidator(_full_name)]
Email = Annotated[EmailStr, StringConstraints(max_length=254), AfterValidator(lambda v: v.lower())]
Password = Annotated[str, StringConstraints(min_length=1, max_length=128, strip_whitespace=False)]
SeatCode = Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]?[A-K]$")]
IATA = Annotated[str, StringConstraints(pattern=r"^[A-Za-z]{3}$"), AfterValidator(lambda v: v.upper())]


# ---------------------------------------------------------------- auth & account


class RegisterIn(RequestModel):
    email: Email
    password: Password
    full_name: FullName


class LoginIn(RequestModel):
    email: Email
    password: Password


class ResetRequestIn(RequestModel):
    email: Email


class ResetConfirmIn(RequestModel):
    token: Annotated[str, StringConstraints(min_length=20, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")]
    new_password: Password


class ProfileUpdateIn(RequestModel):
    full_name: FullName


class PasswordChangeIn(RequestModel):
    current_password: Password
    new_password: Password


class AccountDeleteIn(RequestModel):
    password: Password
    confirm: Literal["DELETE"]


class UserOut(APIModel):
    id: uuid.UUID
    email: str
    full_name: str
    created_at: dt.datetime


class SessionOut(APIModel):
    authenticated: bool
    user: UserOut | None
    csrf_token: str


class MessageOut(APIModel):
    detail: str


# ---------------------------------------------------------------- reference data


class AirportOut(APIModel):
    iata: str
    name: str
    city: str
    country: str
    timezone: str


class DeckOut(APIModel):
    id: str
    floor_y: float
    ceiling_height: float
    cabin_width: float
    start_station: float
    end_station: float


class ProductOut(APIModel):
    id: str
    name: str
    seat_length: float
    features: list[str]
    amenities: list[str]


class SectionOut(APIModel):
    index: int
    cabin: Cabin
    deck: str
    product: str
    first_row: int
    last_row: int
    start_station: float
    end_station: float
    aisles: list[float]
    seat_width: float
    pitch: float
    groups: list[str]


class SeatLayoutOut(APIModel):
    code: str
    row: int
    letter: str
    cabin: Cabin
    deck: str
    section: int
    x: float
    station: float
    position: Literal["window", "middle", "aisle"]
    features: list[str]


class SeatOut(SeatLayoutOut):
    status: Literal["available", "occupied"]
    fee_minor: int


class DoorOut(APIModel):
    deck: str
    station: float


class AircraftSummaryOut(APIModel):
    code: str
    name: str
    manufacturer: str
    tagline: str
    description: str
    cabins: list[Cabin]
    seat_counts: dict[str, int]
    length: float
    wingspan: float
    height: float
    cruise_kmh: int
    range_km: int
    engines: int
    highlights: list[str]


class AircraftDetailOut(AircraftSummaryOut):
    fuselage_width: float
    fuselage_height: float
    floor_offset: float
    wing_root_station: float
    wing_sweep_deg: float
    decks: list[DeckOut]
    doors: list[DoorOut]
    entry_doors: dict[str, float]
    stairs_station: float | None
    products: dict[str, ProductOut]
    sections: list[SectionOut]


class AircraftLayoutOut(AircraftDetailOut):
    seats: list[SeatLayoutOut]


# ---------------------------------------------------------------- flights


class FlightOut(APIModel):
    id: int
    flight_number: str
    origin: AirportOut
    destination: AirportOut
    departure_at: dt.datetime
    arrival_at: dt.datetime
    departure_local: str
    arrival_local: str
    duration_minutes: int
    distance_km: int
    aircraft_code: str
    aircraft_name: str


class CabinOfferOut(APIModel):
    cabin: Cabin
    fare_minor: int
    taxes_minor: int
    seats_available: int
    product_name: str


class FlightOfferOut(FlightOut):
    cabins: list[CabinOfferOut]


class SearchOut(APIModel):
    origin: AirportOut
    destination: AirportOut
    date: dt.date
    passengers: int
    cabin: Cabin | None
    currency: str
    offers: list[FlightOfferOut]


class SeatMapOut(APIModel):
    flight: FlightOut
    aircraft: AircraftDetailOut
    currency: str
    seats: list[SeatOut]


# ---------------------------------------------------------------- bookings


class SegmentIn(RequestModel):
    flight_id: int = Field(gt=0, lt=2**31)
    direction: Literal["outbound", "return"]
    seats: list[SeatCode] = Field(min_length=1, max_length=9)


class PassengerIn(RequestModel):
    first_name: PersonName
    last_name: PersonName


class BookingCreateIn(RequestModel):
    trip_type: Literal["oneway", "return"]
    cabin: Cabin
    segments: list[SegmentIn] = Field(min_length=1, max_length=2)
    passengers: list[PassengerIn] = Field(min_length=1, max_length=9)


class BookingConfirmIn(RequestModel):
    accept_demo_terms: Literal[True]


class PassengerOut(APIModel):
    position: int
    first_name: str
    last_name: str


class SegmentSeatOut(APIModel):
    passenger_position: int
    seat_code: str
    fee_minor: int


class SegmentOut(APIModel):
    direction: str
    flight: FlightOut
    seats: list[SegmentSeatOut]


class BookingOut(APIModel):
    id: uuid.UUID
    reference: str
    status: Literal["pending", "confirmed", "cancelled", "expired"]
    trip_type: str
    cabin: Cabin
    passenger_count: int
    currency: str
    total_minor: int
    price_breakdown: dict
    hold_expires_at: dt.datetime | None
    created_at: dt.datetime
    confirmed_at: dt.datetime | None
    cancelled_at: dt.datetime | None
    can_cancel: bool
    segments: list[SegmentOut]
    passengers: list[PassengerOut]


class BookingListOut(APIModel):
    bookings: list[BookingOut]
