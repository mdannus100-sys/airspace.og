import datetime as dt
import uuid

import pytest
from sqlalchemy import select, update

from app.db import session_factory
from app.models import Booking, BookingEvent, Flight, SeatAssignment
from app.pricing import base_fare_minor, taxes_minor

from .conftest import available_seats, booking_payload, find_offer, future_date, idem


@pytest.fixture
def traveller(api):
    api.register()
    return api


def _seat_status(api, flight_id, code):
    return next(s for s in api.get(f"/api/flights/{flight_id}/seatmap").json()["seats"] if s["code"] == code)["status"]


def test_hold_confirm_and_history(traveller):
    offer = find_offer(traveller)
    seats = available_seats(traveller, offer["id"], "economy", 2)
    r = traveller.post("/api/bookings", booking_payload(offer["id"], seats), headers=idem())
    assert r.status_code == 201, r.text
    booking = r.json()
    assert booking["status"] == "pending" and len(booking["reference"]) == 6
    assert booking["holdExpiresAt"] is not None
    assert [s["seatCode"] for s in booking["segments"][0]["seats"]] == seats
    assert _seat_status(traveller, offer["id"], seats[0]) == "occupied"

    r = traveller.post(f"/api/bookings/{booking['id']}/confirm", {"acceptDemoTerms": True}, headers=idem())
    assert r.status_code == 200 and r.json()["status"] == "confirmed" and r.json()["holdExpiresAt"] is None

    history = traveller.get("/api/bookings").json()["bookings"]
    assert [b["reference"] for b in history] == [booking["reference"]]


def test_price_is_computed_by_the_server(traveller):
    offer = find_offer(traveller, cabin="business")
    seats = available_seats(traveller, offer["id"], "business", 2)
    booking = traveller.post("/api/bookings", booking_payload(offer["id"], seats, cabin="business"), headers=idem()).json()
    with session_factory()() as db:
        flight = db.get(Flight, offer["id"])
        expected = 2 * (base_fare_minor(flight, "business") + taxes_minor("business"))
    assert booking["totalMinor"] == expected  # business seat selection is complimentary
    assert booking["priceBreakdown"]["totalMinor"] == expected


@pytest.mark.parametrize("field", ["totalMinor", "price", "status", "feeMinor"])
def test_client_supplied_prices_or_statuses_are_rejected(traveller, field):
    offer = find_offer(traveller)
    seats = available_seats(traveller, offer["id"], "economy")
    payload = booking_payload(offer["id"], seats) | {field: 1}
    assert traveller.post("/api/bookings", payload, headers=idem()).status_code == 422
    seg_payload = booking_payload(offer["id"], seats)
    seg_payload["segments"][0][field] = 0
    assert traveller.post("/api/bookings", seg_payload, headers=idem()).status_code == 422


def test_manipulated_seat_requests_rejected(traveller):
    offer = find_offer(traveller)
    fid = offer["id"]
    economy = available_seats(traveller, fid, "economy", 2)
    first = available_seats(traveller, fid, "first", 1)
    cases = {
        "seat from another cabin": booking_payload(fid, first),
        "non-existent seat": booking_payload(fid, ["99A"]),
        "letter not on aircraft": booking_payload(fid, ["30I"]),
        "duplicate seats": booking_payload(fid, [economy[0], economy[0]]),
        "seat count mismatch": booking_payload(fid, economy) | {"passengers": [{"firstName": "Solo", "lastName": "Flyer"}]},
        "unknown flight": booking_payload(9_999_999, economy[:1]),
        "return trip with one leg": booking_payload(fid, economy[:1]) | {"tripType": "return"},
    }
    for name, payload in cases.items():
        r = traveller.post("/api/bookings", payload, headers=idem())
        assert r.status_code == 422, (name, r.status_code, r.text)


def test_return_leg_must_reverse_route(traveller):
    out = find_offer(traveller, "LHR", "JFK", days=2)
    wrong = find_offer(traveller, "LHR", "BOS", days=5)
    out_seat = available_seats(traveller, out["id"], "economy")
    wrong_seat = available_seats(traveller, wrong["id"], "economy")
    payload = {
        "tripType": "return",
        "cabin": "economy",
        "segments": [
            {"flightId": out["id"], "direction": "outbound", "seats": out_seat},
            {"flightId": wrong["id"], "direction": "return", "seats": wrong_seat},
        ],
        "passengers": [{"firstName": "Ada", "lastName": "Lovelace"}],
    }
    assert traveller.post("/api/bookings", payload, headers=idem()).status_code == 422


def test_return_booking(traveller):
    out = find_offer(traveller, "LHR", "JFK", days=2)
    back = find_offer(traveller, "JFK", "LHR", days=6)
    payload = {
        "tripType": "return",
        "cabin": "economy",
        "segments": [
            {"flightId": back["id"], "direction": "return", "seats": available_seats(traveller, back["id"], "economy")},
            {"flightId": out["id"], "direction": "outbound", "seats": available_seats(traveller, out["id"], "economy")},
        ],
        "passengers": [{"firstName": "Ada", "lastName": "Lovelace"}],
    }
    r = traveller.post("/api/bookings", payload, headers=idem())
    assert r.status_code == 201, r.text
    assert [s["direction"] for s in r.json()["segments"]] == ["outbound", "return"]
    assert len(r.json()["priceBreakdown"]["segments"]) == 2


def test_occupied_seat_cannot_be_booked(traveller, make_api):
    offer = find_offer(traveller)
    seats = traveller.get(f"/api/flights/{offer['id']}/seatmap").json()["seats"]
    occupied = next(s["code"] for s in seats if s["status"] == "occupied" and s["cabin"] == "economy")
    r = traveller.post("/api/bookings", booking_payload(offer["id"], [occupied]), headers=idem())
    assert r.status_code == 409

    free = available_seats(traveller, offer["id"], "economy")
    assert traveller.post("/api/bookings", booking_payload(offer["id"], free), headers=idem()).status_code == 201
    rival = make_api()
    rival.register()
    assert rival.post("/api/bookings", booking_payload(offer["id"], free), headers=idem()).status_code == 409


def test_idempotent_create_returns_the_same_booking(traveller):
    offer = find_offer(traveller)
    seats = available_seats(traveller, offer["id"], "economy")
    key = idem()
    first = traveller.post("/api/bookings", booking_payload(offer["id"], seats), headers=key)
    again = traveller.post("/api/bookings", booking_payload(offer["id"], seats), headers=key)
    assert first.status_code == again.status_code == 201
    assert first.json()["id"] == again.json()["id"]
    assert again.headers.get("Idempotent-Replay") == "true"
    with session_factory()() as db:
        assert len(db.scalars(select(Booking)).all()) == 1

    other = available_seats(traveller, offer["id"], "economy", 3)[2:]
    conflict = traveller.post("/api/bookings", booking_payload(offer["id"], other), headers=key)
    assert conflict.status_code == 422


def test_idempotency_key_is_required_and_validated(traveller):
    offer = find_offer(traveller)
    payload = booking_payload(offer["id"], available_seats(traveller, offer["id"], "economy"))
    assert traveller.post("/api/bookings", payload).status_code == 422
    assert traveller.post("/api/bookings", payload, headers={"Idempotency-Key": "short"}).status_code == 422
    assert traveller.post("/api/bookings", payload, headers={"Idempotency-Key": "bad key with spaces!!"}).status_code == 422


def test_duplicate_confirm_is_safe(traveller):
    offer = find_offer(traveller)
    booking = traveller.post("/api/bookings", booking_payload(offer["id"], available_seats(traveller, offer["id"], "economy")), headers=idem()).json()
    key = idem()
    a = traveller.post(f"/api/bookings/{booking['id']}/confirm", {"acceptDemoTerms": True}, headers=key)
    b = traveller.post(f"/api/bookings/{booking['id']}/confirm", {"acceptDemoTerms": True}, headers=key)
    assert a.status_code == b.status_code == 200 and b.headers.get("Idempotent-Replay") == "true"
    with session_factory()() as db:
        events = db.scalars(select(BookingEvent.event_type).where(BookingEvent.booking_reference == booking["reference"])).all()
    assert events.count("confirmed") == 1


def test_confirm_requires_explicit_demo_acceptance(traveller):
    offer = find_offer(traveller)
    booking = traveller.post("/api/bookings", booking_payload(offer["id"], available_seats(traveller, offer["id"], "economy")), headers=idem()).json()
    assert traveller.post(f"/api/bookings/{booking['id']}/confirm", {"acceptDemoTerms": False}, headers=idem()).status_code == 422
    assert traveller.post(f"/api/bookings/{booking['id']}/confirm", {"acceptDemoTerms": True, "cardNumber": "4111111111111111"}, headers=idem()).status_code == 422


def test_expired_hold_cannot_be_confirmed_and_releases_seats(traveller):
    offer = find_offer(traveller)
    seats = available_seats(traveller, offer["id"], "economy")
    booking = traveller.post("/api/bookings", booking_payload(offer["id"], seats), headers=idem()).json()
    past = dt.datetime.now(dt.UTC) - dt.timedelta(seconds=1)
    with session_factory()() as db:
        db.execute(update(Booking).values(hold_expires_at=past))
        db.execute(update(SeatAssignment).where(SeatAssignment.booking_id == uuid.UUID(booking["id"])).values(hold_expires_at=past))
        db.commit()
    assert _seat_status(traveller, offer["id"], seats[0]) == "available"  # expired holds don't block others
    r = traveller.post(f"/api/bookings/{booking['id']}/confirm", {"acceptDemoTerms": True}, headers=idem())
    assert r.status_code == 409
    assert traveller.get(f"/api/bookings/{booking['id']}").json()["status"] == "expired"
    again = traveller.post("/api/bookings", booking_payload(offer["id"], seats), headers=idem())
    assert again.status_code == 201


def test_cancellation_releases_seats_and_is_audited(traveller):
    offer = find_offer(traveller)
    seats = available_seats(traveller, offer["id"], "economy")
    booking = traveller.post("/api/bookings", booking_payload(offer["id"], seats), headers=idem()).json()
    traveller.post(f"/api/bookings/{booking['id']}/confirm", {"acceptDemoTerms": True}, headers=idem())
    r = traveller.post(f"/api/bookings/{booking['id']}/cancel")
    assert r.status_code == 200 and r.json()["status"] == "cancelled" and r.json()["canCancel"] is False
    assert _seat_status(traveller, offer["id"], seats[0]) == "available"
    assert traveller.post(f"/api/bookings/{booking['id']}/cancel").status_code == 409
    with session_factory()() as db:
        events = db.scalars(
            select(BookingEvent.event_type).where(BookingEvent.booking_reference == booking["reference"]).order_by(BookingEvent.id)
        ).all()
    assert events == ["hold_created", "confirmed", "cancelled"]


def test_pending_hold_limit(traveller):
    offer = find_offer(traveller)
    seats = available_seats(traveller, offer["id"], "economy", 4)
    codes = [traveller.post("/api/bookings", booking_payload(offer["id"], [s]), headers=idem()).status_code for s in seats]
    assert codes == [201, 201, 201, 409]


def test_departed_or_imminent_flights_cannot_be_booked(traveller):
    offer = find_offer(traveller)
    seats = available_seats(traveller, offer["id"], "economy")
    with session_factory()() as db:
        soon = dt.datetime.now(dt.UTC) + dt.timedelta(minutes=30)
        db.execute(update(Flight).where(Flight.id == offer["id"]).values(departure_at=soon, arrival_at=soon + dt.timedelta(hours=7)))
        db.commit()
    assert traveller.post("/api/bookings", booking_payload(offer["id"], seats), headers=idem()).status_code == 422


@pytest.mark.parametrize("name", ["<script>alert(1)</script>", "Robert'); DROP TABLE bookings;--", "A" * 51, "   "])
def test_passenger_names_are_validated(traveller, name):
    offer = find_offer(traveller)
    payload = booking_payload(offer["id"], available_seats(traveller, offer["id"], "economy"))
    payload["passengers"][0]["firstName"] = name
    assert traveller.post("/api/bookings", payload, headers=idem()).status_code == 422


def test_international_names_are_accepted(traveller):
    offer = find_offer(traveller)
    payload = booking_payload(offer["id"], available_seats(traveller, offer["id"], "economy"), names=[("Zoë", "Ó Briain-Ngũgĩ")])
    r = traveller.post("/api/bookings", payload, headers=idem())
    assert r.status_code == 201 and r.json()["passengers"][0]["lastName"] == "Ó Briain-Ngũgĩ"


def test_search_hides_cabins_without_enough_seats(traveller):
    r = traveller.get("/api/flights/search", params={"origin": "LHR", "destination": "JFK", "date": future_date(3), "passengers": 9, "cabin": "first"})
    assert r.json()["offers"] == []  # only 8 First suites exist
