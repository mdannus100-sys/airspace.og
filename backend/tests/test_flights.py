from sqlalchemy import func, select

from app.aircraft import AIRCRAFT, layout_for
from app.db import session_factory
from app.models import Flight

from .conftest import find_offer, future_date


def test_health_reports_demo(api):
    body = api.get("/api/health").json()
    assert body["demo"] is True and "No Real Tickets" in body["notice"]


def test_schedule_has_at_least_fifty_fictional_flights(app):
    with session_factory()() as db:
        assert db.scalar(select(func.count(Flight.id))) >= 50
        assert db.scalar(select(func.count(func.distinct(Flight.flight_number)))) >= 50


def test_airport_autocomplete(api):
    codes = [a["iata"] for a in api.get("/api/airports", params={"q": "lon"}).json()]
    assert codes[0] == "LHR"
    assert [a["iata"] for a in api.get("/api/airports", params={"q": "jfk"}).json()][0] == "JFK"
    assert any(a["iata"] == "HND" for a in api.get("/api/airports", params={"q": "tokyo"}).json())


def test_autocomplete_treats_wildcards_and_quotes_as_text(api):
    for payload in ["%", "_", "' OR '1'='1", "\"; DROP TABLE users; --"]:
        r = api.get("/api/airports", params={"q": payload})
        assert r.status_code == 200
        assert r.json() == []


def test_one_way_search_returns_priced_offers(api):
    r = api.get("/api/flights/search", params={"origin": "LHR", "destination": "JFK", "date": future_date(4), "passengers": 2})
    assert r.status_code == 200
    body = r.json()
    assert len(body["offers"]) == 2  # two daily frequencies
    offer = body["offers"][0]
    assert offer["aircraftCode"] == "B77W"
    cabins = {c["cabin"]: c for c in offer["cabins"]}
    assert set(cabins) == {"first", "business", "economy"}
    assert cabins["first"]["fareMinor"] > cabins["business"]["fareMinor"] > cabins["economy"]["fareMinor"]
    assert all(c["seatsAvailable"] >= 2 for c in cabins.values())


def test_return_search_and_cabin_filter(api):
    out = api.get("/api/flights/search", params={"origin": "LHR", "destination": "BOS", "date": future_date(2)}).json()
    back = api.get("/api/flights/search", params={"origin": "BOS", "destination": "LHR", "date": future_date(6)}).json()
    assert out["offers"] and back["offers"]
    first_only = api.get("/api/flights/search", params={"origin": "LHR", "destination": "BOS", "date": future_date(2), "cabin": "first"}).json()
    assert first_only["offers"] == []  # the 787-9 has no First cabin
    business = api.get("/api/flights/search", params={"origin": "LHR", "destination": "BOS", "date": future_date(2), "cabin": "business"}).json()
    assert [c["cabin"] for c in business["offers"][0]["cabins"]] == ["business"]


def test_search_rejects_injection_and_bad_input(api):
    assert api.get("/api/flights/search", params={"origin": "LHR' OR 1=1--", "destination": "JFK", "date": future_date()}).status_code == 422
    assert api.get("/api/flights/search", params={"origin": "LHR", "destination": "LHR", "date": future_date()}).status_code == 422
    assert api.get("/api/flights/search", params={"origin": "LHR", "destination": "JFK", "date": "tomorrow"}).status_code == 422
    assert api.get("/api/flights/search", params={"origin": "LHR", "destination": "JFK", "date": future_date(), "passengers": 10}).status_code == 422


def test_seatmap_layout_and_classification(api):
    offer = find_offer(api)
    body = api.get(f"/api/flights/{offer['id']}/seatmap", params={"cabin": "economy"}).json()
    seats = {s["code"]: s for s in body["seats"]}
    layout = layout_for("B77W")
    assert len(seats) == len(layout.seats) == 350
    assert seats["20A"]["position"] == "window" and seats["21B"]["position"] == "middle"
    assert seats["21C"]["position"] == "aisle" and seats["21D"]["position"] == "aisle"
    assert seats["21E"]["position"] == "middle" and seats["21K"]["position"] == "window"
    assert "extra-legroom" in seats["20A"]["features"] and seats["20A"]["feeMinor"] == 6500
    assert seats["1A"]["cabin"] == "first" and seats["1A"]["feeMinor"] == 0
    statuses = {s["status"] for s in body["seats"]}
    assert statuses == {"available", "occupied"}
    assert body["aircraft"]["entryDoors"]["main"] == 13.7


def test_all_aircraft_layouts_are_consistent(api):
    listing = api.get("/api/aircraft").json()
    assert [a["code"] for a in listing] == list(AIRCRAFT)
    for code in AIRCRAFT:
        detail = api.get(f"/api/aircraft/{code}").json()
        for seat in detail["seats"]:
            deck = next(d for d in detail["decks"] if d["id"] == seat["deck"])
            assert abs(seat["x"]) < deck["cabinWidth"] / 2, (code, seat["code"])
            assert deck["startStation"] <= seat["station"] <= deck["endStation"], (code, seat["code"])
    a380 = api.get("/api/aircraft/A388").json()
    assert {s["deck"] for s in a380["seats"]} == {"main", "upper"}
    assert api.get("/api/aircraft/XXXX").status_code == 404
