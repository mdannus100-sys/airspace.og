"""Concurrent seat selection and duplicate submissions.

On SQLite writers are serialised (BEGIN IMMEDIATE); on PostgreSQL (ASO_TEST_DATABASE_URL) the
transactions genuinely race and the partial unique index arbitrates.
"""

import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import select

from app.db import session_factory
from app.models import Booking, SeatAssignment

from .conftest import available_seats, booking_payload, find_offer

WORKERS = 8


def test_concurrent_holds_on_one_seat_produce_exactly_one_winner(make_api):
    clients = [make_api() for _ in range(WORKERS)]
    for c in clients:
        c.register()
    offer = find_offer(clients[0])
    seat = available_seats(clients[0], offer["id"], "economy")
    barrier = threading.Barrier(WORKERS)

    def attempt(client):
        barrier.wait()
        return client.post("/api/bookings", booking_payload(offer["id"], seat), headers={"Idempotency-Key": uuid.uuid4().hex}).status_code

    with ThreadPoolExecutor(WORKERS) as pool:
        codes = list(pool.map(attempt, clients))

    assert codes.count(201) == 1, codes
    assert codes.count(409) == WORKERS - 1, codes
    with session_factory()() as db:
        active = db.scalars(
            select(SeatAssignment).where(
                SeatAssignment.flight_id == offer["id"], SeatAssignment.seat_code == seat[0], SeatAssignment.active.is_(True)
            )
        ).all()
    assert len(active) == 1


def test_concurrent_duplicate_submissions_create_one_booking(api):
    api.register()
    offer = find_offer(api)
    seats = available_seats(api, offer["id"], "economy")
    key = {"Idempotency-Key": uuid.uuid4().hex}
    barrier = threading.Barrier(WORKERS)

    def attempt(_):
        barrier.wait()
        r = api.post("/api/bookings", booking_payload(offer["id"], seats), headers=key)
        return r.status_code, (r.json().get("id") if r.status_code == 201 else None)

    with ThreadPoolExecutor(WORKERS) as pool:
        results = list(pool.map(attempt, range(WORKERS)))

    ids = {i for code, i in results if code == 201}
    assert len(ids) == 1, results
    assert all(code in (201, 409) for code, _ in results), results
    with session_factory()() as db:
        assert len(db.scalars(select(Booking)).all()) == 1


def test_parallel_bookings_of_different_seats_all_succeed(make_api):
    clients = [make_api() for _ in range(4)]
    for c in clients:
        c.register()
    offer = find_offer(clients[0])
    seats = available_seats(clients[0], offer["id"], "economy", 4)
    barrier = threading.Barrier(4)

    def attempt(pair):
        client, seat = pair
        barrier.wait()
        return client.post("/api/bookings", booking_payload(offer["id"], [seat]), headers={"Idempotency-Key": uuid.uuid4().hex}).status_code

    with ThreadPoolExecutor(4) as pool:
        codes = list(pool.map(attempt, zip(clients, seats)))
    assert codes == [201] * 4
