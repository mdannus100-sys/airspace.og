# airspace.og — cinematic 3D flight-booking demo

> **Demo Experience — No Real Tickets Issued.** All flights, prices and bookings are fictional.
> No payment card or passport data is ever requested.

Search fictional flights between real airports, glide into a 3D cabin, preview any seat in 360°,
select seats for up to nine travellers and complete a simulated booking backed by a transactional,
concurrency-safe seat inventory.

| Layer | Stack |
|---|---|
| Frontend | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4, shadcn/ui (Radix) |
| 3D | three.js r187, React Three Fiber 9, Drei 10, GSAP 3 |
| Backend | Python FastAPI, SQLAlchemy 2.1, Pydantic 2, Alembic |
| Database | PostgreSQL (production / CI) · SQLite (zero-setup local dev) |
| Auth | Server-side sessions, Argon2id, signed session-bound CSRF tokens |
| Tests | Pytest (79), Vitest (18), Playwright e2e + axe accessibility (18) |

## Quick start (Windows / macOS / Linux)

```bash
# 1. API — creates backend/airspace_dev.db, runs migrations and seeds 120 days of flights on first start
cd backend
python -m venv .venv
.venv/Scripts/pip install -r requirements-dev.txt      # macOS/Linux: .venv/bin/pip
.venv/Scripts/python -m uvicorn app.main:create_app --factory --port 8000

# 2. Web — proxies /api/* to the API so cookies stay first-party
cd frontend
npm install
npm run dev            # http://localhost:3000
```

Password-reset e-mails are not sent (no mail provider); in development the reset link is printed in the
API log.

### Using PostgreSQL locally

```bash
docker compose -f infra/docker-compose.yml up -d
# migrations + seed with the privileged role, runtime with the least-privilege role:
ASO_MIGRATION_DATABASE_URL=postgresql+psycopg://airspace_migrator:local-migrator-password@localhost/airspace \
ASO_DATABASE_URL=postgresql+psycopg://airspace_app:local-app-password@localhost/airspace \
  python -m uvicorn app.main:create_app --factory
```

## Deploying (Render)

**Live demo:** https://airspace-og.onrender.com (free plan: the first visit after 15 idle minutes
takes about a minute while the services wake up).

`render.yaml` is a Render Blueprint for the website, the API (Docker) and PostgreSQL, all on the free
plan. In the Render dashboard choose **New → Blueprint**, connect this GitHub repository and apply.
The API container runs migrations, seeds the fictional schedule if the database is empty and
serves on `$PORT` (`backend/start.sh`). Render generates `ASO_SECRET_KEY` and the shared
`ASO_PROXY_SECRET`/`API_PROXY_SECRET`, so the API only answers requests forwarded by the website.
If Render assigns different `onrender.com` URLs than the blueprint expects, update `BACKEND_URL`
(website) and `ASO_TRUSTED_ORIGINS` (API). Free services sleep after 15 idle minutes and the free
database expires after 30 days.

The live blueprint was created from the public repository URL, so pushes do not deploy on their own:
use **Manual sync** on the blueprint (or give Render's GitHub app access to the repository to turn on
auto-deploy). To run the browser tests against a deployed site:
`E2E_BASE_URL=https://airspace-og.onrender.com npx playwright test`.

## Tests

```bash
cd backend  && .venv/Scripts/python -m pytest          # set ASO_TEST_DATABASE_URL to run on PostgreSQL
cd frontend && npm run lint && npm run typecheck && npm test
cd frontend && npx playwright install chromium && npm run test:e2e   # reuses running dev servers
```

## What's where

```
backend/app/
  aircraft.py        single source of truth: 4 aircraft, decks, sections, seat geometry & classification
  services/booking.py  hold → confirm → cancel, idempotency, audit trail, concurrency model
  security/          Argon2id, sessions, CSRF tokens, rate limiter, headers & body-size middleware
  routers/           auth, account (export/delete), catalogue (airports, aircraft, search, seat map), bookings
frontend/src/
  lib/camera/planner.ts   camera path planning: aisle routing, collision volumes, timing, orientation
  components/experience/  R3F scene: procedural exterior/interior, instanced seats, camera director, HUD
  components/seatmap/     accessible 2D seat map (also the no-WebGL fallback)
  app/                    pages: search, fleet, booking journey, account, privacy
docs/                MILESTONES · ARCHITECTURE · SECURITY · LIMITATIONS
infra/               PostgreSQL compose file and least-privilege role script
```

**Read [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md)** — notably, the aircraft are procedural
three.js models generated from published dimensions, not photoreal Blender/GLB assets.
