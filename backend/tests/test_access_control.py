import re
import uuid

from app.main import PUBLIC_ROUTES

from .conftest import available_seats, booking_payload, find_offer, idem


def test_deny_by_default_every_non_public_route_requires_auth(app, make_api):
    client = make_api()
    client.bootstrap()
    checked = 0
    # The OpenAPI document lists every API route regardless of how routers are nested internally.
    for route_path, operations in app.openapi()["paths"].items():
        for method in (m.upper() for m in operations):
            if (method, route_path) in PUBLIC_ROUTES:
                continue
            path = re.sub(r"\{[^}]+\}", str(uuid.uuid4()), route_path)
            r = client.send(method, path, json={})
            assert r.status_code == 401, f"{method} {route_path} returned {r.status_code}"
            checked += 1
    assert checked >= 10  # 5 account + 5 booking operations at the time of writing
    assert {p for _, p in PUBLIC_ROUTES} <= set(app.openapi()["paths"])  # allow-list has no stale entries


def _hold(api, seats=1):
    offer = find_offer(api)
    codes = available_seats(api, offer["id"], "economy", seats)
    r = api.post("/api/bookings", booking_payload(offer["id"], codes), headers=idem())
    assert r.status_code == 201, r.text
    return r.json()


def test_users_cannot_read_or_modify_each_others_bookings(make_api):
    alice, mallory = make_api(), make_api()
    alice.register()
    mallory.register()
    booking = _hold(alice)

    assert mallory.get(f"/api/bookings/{booking['id']}").status_code == 404
    assert mallory.post(f"/api/bookings/{booking['id']}/confirm", {"acceptDemoTerms": True}, headers=idem()).status_code == 404
    assert mallory.post(f"/api/bookings/{booking['id']}/cancel").status_code == 404
    assert mallory.get("/api/bookings").json()["bookings"] == []
    assert mallory.get("/api/account/data").json()["bookings"] == []

    still = alice.get(f"/api/bookings/{booking['id']}").json()
    assert still["status"] == "pending"


def test_client_cannot_choose_the_owner(make_api):
    alice, mallory = make_api(), make_api()
    victim = alice.register()
    mallory.register()
    offer = find_offer(mallory)
    seat = available_seats(mallory, offer["id"], "economy")
    payload = booking_payload(offer["id"], seat) | {"userId": victim["id"]}
    assert mallory.post("/api/bookings", payload, headers=idem()).status_code == 422


def test_anonymous_users_cannot_book(make_api):
    anon = make_api()
    offer = find_offer(anon)
    r = anon.post("/api/bookings", booking_payload(offer["id"], ["30A"]), headers=idem())
    assert r.status_code == 401
