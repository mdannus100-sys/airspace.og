"""SQLAlchemy ORM models.

Money is stored as integer minor units (pence). Timestamps are always timezone-aware UTC.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    TypeDecorator,
    UniqueConstraint,
    Uuid,
    true,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator[datetime]):
    """Timezone-aware UTC datetimes on every backend (SQLite stores them naive)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetimes are not allowed")
        value = value.astimezone(UTC)
        return value.replace(tzinfo=None) if dialect.name == "sqlite" else value

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    full_name: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(String(16), default="customer")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    password_changed_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    __table_args__ = (CheckConstraint("role IN ('customer', 'admin')", name="ck_users_role"),)


class UserSession(Base):
    """Server-side session. ``id`` is the SHA-256 of the cookie token — the raw token is never stored."""

    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)

    user: Mapped[User] = relationship(lazy="joined")


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class Airport(Base):
    __tablename__ = "airports"

    iata: Mapped[str] = mapped_column(String(3), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    city: Mapped[str] = mapped_column(String(80))
    country: Mapped[str] = mapped_column(String(80))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    timezone: Mapped[str] = mapped_column(String(64))


class AircraftType(Base):
    __tablename__ = "aircraft_types"

    code: Mapped[str] = mapped_column(String(8), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    manufacturer: Mapped[str] = mapped_column(String(40))


class Flight(Base):
    __tablename__ = "flights"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    flight_number: Mapped[str] = mapped_column(String(8))
    origin: Mapped[str] = mapped_column(ForeignKey("airports.iata"))
    destination: Mapped[str] = mapped_column(ForeignKey("airports.iata"))
    departure_at: Mapped[datetime] = mapped_column(UTCDateTime)
    arrival_at: Mapped[datetime] = mapped_column(UTCDateTime)
    aircraft_code: Mapped[str] = mapped_column(ForeignKey("aircraft_types.code"))
    distance_km: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="scheduled")
    inventory_initialized: Mapped[bool] = mapped_column(Boolean, default=False)

    origin_airport: Mapped[Airport] = relationship(foreign_keys=[origin], lazy="joined", innerjoin=True)
    destination_airport: Mapped[Airport] = relationship(foreign_keys=[destination], lazy="joined", innerjoin=True)

    __table_args__ = (
        UniqueConstraint("flight_number", "departure_at", name="uq_flight_number_departure"),
        Index("ix_flights_route_departure", "origin", "destination", "departure_at"),
        CheckConstraint("origin <> destination", name="ck_flights_distinct_airports"),
        CheckConstraint("arrival_at > departure_at", name="ck_flights_arrival_after_departure"),
    )


BOOKING_STATUSES = ("pending", "confirmed", "cancelled", "expired")


class Booking(Base):
    __tablename__ = "bookings"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    reference: Mapped[str] = mapped_column(String(6), unique=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    trip_type: Mapped[str] = mapped_column(String(8))
    cabin: Mapped[str] = mapped_column(String(16))
    passenger_count: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3), default="GBP")
    total_minor: Mapped[int] = mapped_column(Integer)
    price_breakdown: Mapped[dict] = mapped_column(JSON)
    hold_expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    confirmed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)

    segments: Mapped[list[BookingSegment]] = relationship(
        back_populates="booking", cascade="all, delete-orphan", order_by="BookingSegment.sequence"
    )
    passengers: Mapped[list[Passenger]] = relationship(
        back_populates="booking", cascade="all, delete-orphan", order_by="Passenger.position"
    )
    seat_assignments: Mapped[list[SeatAssignment]] = relationship(
        back_populates="booking", cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'confirmed', 'cancelled', 'expired')", name="ck_bookings_status"
        ),
        CheckConstraint("trip_type IN ('oneway', 'return')", name="ck_bookings_trip_type"),
        CheckConstraint("cabin IN ('economy', 'business', 'first')", name="ck_bookings_cabin"),
        CheckConstraint("total_minor >= 0", name="ck_bookings_total_non_negative"),
        CheckConstraint("passenger_count BETWEEN 1 AND 9", name="ck_bookings_passenger_count"),
    )


class BookingSegment(Base):
    __tablename__ = "booking_segments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("bookings.id", ondelete="CASCADE"), index=True)
    flight_id: Mapped[int] = mapped_column(ForeignKey("flights.id"), index=True)
    direction: Mapped[str] = mapped_column(String(8))
    sequence: Mapped[int] = mapped_column(Integer)

    booking: Mapped[Booking] = relationship(back_populates="segments")
    flight: Mapped[Flight] = relationship(lazy="joined")

    __table_args__ = (
        UniqueConstraint("booking_id", "direction", name="uq_segment_direction"),
        CheckConstraint("direction IN ('outbound', 'return')", name="ck_segment_direction"),
    )


class Passenger(Base):
    """Minimal passenger data: name only. No passport, date of birth or contact details."""

    __tablename__ = "passengers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("bookings.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    first_name: Mapped[str] = mapped_column(String(50))
    last_name: Mapped[str] = mapped_column(String(50))

    booking: Mapped[Booking] = relationship(back_populates="passengers")

    __table_args__ = (UniqueConstraint("booking_id", "position", name="uq_passenger_position"),)


SEAT_STATUSES = ("blocked", "held", "confirmed", "released", "expired")


class SeatAssignment(Base):
    """One row per seat claim. Only ``active`` rows count; the partial unique index below is the
    database-level guarantee that a seat on a flight can never have two active claims."""

    __tablename__ = "seat_assignments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    flight_id: Mapped[int] = mapped_column(ForeignKey("flights.id"), index=True)
    seat_code: Mapped[str] = mapped_column(String(4))
    booking_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("bookings.id", ondelete="CASCADE"), nullable=True, index=True
    )
    passenger_id: Mapped[int | None] = mapped_column(
        ForeignKey("passengers.id", ondelete="CASCADE"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(12))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    fee_minor: Mapped[int] = mapped_column(Integer, default=0)
    hold_expires_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    released_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)

    booking: Mapped[Booking | None] = relationship(back_populates="seat_assignments")
    passenger: Mapped[Passenger | None] = relationship()

    __table_args__ = (
        CheckConstraint(
            "status IN ('blocked', 'held', 'confirmed', 'released', 'expired')", name="ck_seat_status"
        ),
    )


# Partial unique index: at most one *active* claim per (flight, seat). Declared after the class so the
# predicate can reference the mapped column.
Index(
    "uq_seat_active_per_flight",
    SeatAssignment.flight_id,
    SeatAssignment.seat_code,
    unique=True,
    postgresql_where=SeatAssignment.active == true(),
    sqlite_where=SeatAssignment.active == true(),
)


class BookingEvent(Base):
    """Append-only audit trail of booking state changes. Contains no personal data."""

    __tablename__ = "booking_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("bookings.id", ondelete="SET NULL"), nullable=True, index=True
    )
    booking_reference: Mapped[str] = mapped_column(String(6))
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    event_type: Mapped[str] = mapped_column(String(32))
    from_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    to_status: Mapped[str] = mapped_column(String(16))
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class IdempotencyKey(Base):
    __tablename__ = "idempotency_keys"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    scope: Mapped[str] = mapped_column(String(32))
    key: Mapped[str] = mapped_column(String(64))
    request_hash: Mapped[str] = mapped_column(String(64))
    resource_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    response_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    __table_args__ = (UniqueConstraint("user_id", "scope", "key", name="uq_idempotency_user_scope_key"),)
