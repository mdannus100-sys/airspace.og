"""Test fixtures.

Runs against SQLite by default. Set ``ASO_TEST_DATABASE_URL`` to a disposable PostgreSQL database
(as CI does) to run the identical suite — including the concurrency tests — on PostgreSQL.
"""

from __future__ import annotations

import datetime as dt
import os
import uuid
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, update

from app.config import Settings
from app.db import session_factory
from app.main import create_app, run_migrations
from app.models import (
    Booking,
    BookingEvent,
    BookingSegment,
    Flight,
    IdempotencyKey,
    Passenger,
    PasswordResetToken,
    SeatAssignment,
    User,
    UserSession,
)
from app.security import mailer
from app.seed import seed

PASSWORD = "Correct-Horse-Battery-9"
ORIGIN = "http://testserver"


@pytest.fixture(scope="session")
def settings(tmp_path_factory) -> Settings:
    url = os.environ.get("ASO_TEST_DATABASE_URL") or f"sqlite:///{tmp_path_factory.mktemp('db') / 'test.db'}"
    return Settings(
        environment="test",
        database_url=url,
        secret_key="test-secret-key-0123456789abcdef0123456789abcdef",
        trusted_origins=[ORIGIN, "http://localhost:3000"],
        argon2_time_cost=1,
        argon2_memory_kib=8 * 1024,
        argon2_parallelism=1,
        auto_seed=False,
    )


@pytest.fixture(scope="session")
def app(settings):
    run_migrations(settings.database_url)
    application = create_app(settings)
    with session_factory()() as db:
        seed(db, start=dt.date.today(), days=10, reset=True)
    return application


@pytest.fixture(autouse=True)
def _clean(app) -> Iterator[None]:
    yield
    with session_factory()() as db:
        for model in (IdempotencyKey, BookingEvent, SeatAssignment, Passenger, BookingSegment, Booking,
                      PasswordResetToken, UserSession, User):
            db.execute(delete(model))
        db.execute(update(Flight).values(inventory_initialized=False))
        db.commit()
    app.state.rate_limiter.reset()
    mailer.OUTBOX.clear()


class Api:
    """Thin browser-like client: keeps cookies and mirrors the CSRF token into a header."""

    def __init__(self, app) -> None:
        self.http = TestClient(app, base_url=ORIGIN, raise_server_exceptions=False)
        self.csrf: str | None = None
        self.user: dict | None = None

    def _capture(self, response):
        try:
            body = response.json()
        except ValueError:
            return response
        if isinstance(body, dict) and "csrfToken" in body:
            self.csrf = body["csrfToken"]
        return response

    def bootstrap(self) -> dict:
        return self._capture(self.http.get("/api/auth/session")).json()

    def get(self, url: str, **kw):
        return self.http.get(url, **kw)

    def send(self, method: str, url: str, json=None, headers: dict | None = None, csrf: bool = True):
        if csrf and self.csrf is None:
            self.bootstrap()
        h = {"Origin": ORIGIN}
        if csrf and self.csrf:
            h["X-CSRF-Token"] = self.csrf
        h.update(headers or {})
        return self._capture(self.http.request(method, url, json=json, headers=h))

    def post(self, url: str, json=None, **kw):
        return self.send("POST", url, json=json, **kw)

    def patch(self, url: str, json=None, **kw):
        return self.send("PATCH", url, json=json, **kw)

    def register(self, email: str | None = None, password: str = PASSWORD, name: str = "Ada Traveller") -> dict:
        email = email or f"user-{uuid.uuid4().hex[:10]}@example.com"
        r = self.post("/api/auth/register", {"email": email, "password": password, "fullName": name})
        assert r.status_code == 201, r.text
        self.user = r.json()["user"] | {"password": password}
        return self.user

    def login(self, email: str, password: str = PASSWORD):
        return self.post("/api/auth/login", {"email": email, "password": password})


@pytest.fixture
def api(app) -> Api:
    return Api(app)


@pytest.fixture
def make_api(app):
    return lambda: Api(app)


def future_date(days: int = 3) -> str:
    return (dt.date.today() + dt.timedelta(days=days)).isoformat()


def find_offer(api: Api, origin="LHR", destination="JFK", days=3, cabin="economy", passengers=1) -> dict:
    r = api.get("/api/flights/search", params={"origin": origin, "destination": destination, "date": future_date(days),
                                               "passengers": passengers, "cabin": cabin})
    assert r.status_code == 200, r.text
    offers = r.json()["offers"]
    assert offers, "expected at least one offer"
    return offers[0]


def available_seats(api: Api, flight_id: int, cabin: str, count: int = 1, position: str | None = None) -> list[str]:
    seats = api.get(f"/api/flights/{flight_id}/seatmap", params={"cabin": cabin}).json()["seats"]
    picks = [s["code"] for s in seats if s["cabin"] == cabin and s["status"] == "available"
             and (position is None or s["position"] == position)]
    assert len(picks) >= count
    return picks[:count]


def booking_payload(flight_id: int, seats: list[str], cabin="economy", names=None) -> dict:
    names = names or [("Ada", "Lovelace"), ("Alan", "Turing"), ("Grace", "Hopper")][: len(seats)]
    return {
        "tripType": "oneway",
        "cabin": cabin,
        "segments": [{"flightId": flight_id, "direction": "outbound", "seats": seats}],
        "passengers": [{"firstName": f, "lastName": l} for f, l in names],
    }


def idem() -> dict:
    return {"Idempotency-Key": uuid.uuid4().hex}
