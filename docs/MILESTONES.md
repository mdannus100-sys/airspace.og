# airspace.og — Milestone plan & status

Status legend: ✅ done and tested · 🟡 done with caveats (see notes) · ⬜ not started

| # | Milestone | Status | Notes |
|---|-----------|--------|-------|
| 1 | Architecture, database & design system | ✅ | FastAPI + SQLAlchemy 2.1 + Alembic migration; Next.js 16 + Tailwind 4 + shadcn/ui; brand tokens (midnight navy, champagne gold, ivory) |
| 2 | Homepage & flight search | ✅ | Cinematic hero (3D 777 orbit), airport autocomplete, one-way/return, dates, travellers, cabin filter, results with per-cabin fares |
| 3 | FastAPI backend & authentication | ✅ | Argon2id, hashed server-side sessions, signed CSRF, rate limits, reset tokens, profile, export, deletion |
| 4 | Boeing 777 exterior & cabins | 🟡 | Complete and interactive, but **procedural** three.js geometry — not photoreal Blender/GLB models |
| 5 | Cinematic camera navigation engine | ✅ | Spline paths, quaternion blending, aisle routing, collision volumes + runtime clamping, interrupt/pause/reverse/skip, reduced motion, touch & keyboard look |
| 6 | Interactive seats & cabin animations | ✅ | Instanced seats with status colours, recline, lie-flat, tray, privacy door, 4 lighting presets, daylight + time-lapse, animated clouds |
| 7 | Simulated booking journey | ✅ | Seats (multi-passenger, both legs) → names → 15-min hold → server-priced review → simulated checkout → confirmation → history → cancel |
| 8 | Additional aircraft | 🟡 | A350-900, A380-800 (two decks + stairs), 787-9 layouts & models; same procedural caveat as #4 |
| 9 | Performance, testing & deployment | 🟡 | Instancing, adaptive DPR, lazy 3D, 2D fallback; 79 pytest + 18 vitest + 18 Playwright tests passing; CI, Dockerfile and env templates written — **not deployed**, PostgreSQL suite configured for CI but not run locally |

## Verified in this environment (21 Nov 2026)

* `pytest` (SQLite): **79 passed** — auth, CSRF, access control, injection, booking manipulation,
  idempotency, hold expiry, cancellation, concurrency (8 parallel clients on one seat → 1 winner).
* `vitest`: **18 passed** — camera planner (routing, bounds, collisions, timing, orientation) and
  booking draft logic.
* `playwright` (Chromium, desktop + Pixel 7): **18 passed** — full return-trip booking for two
  passengers through cancellation, sign-in gate, CSP nonce headers, generic auth errors, open-redirect
  guard, axe WCAG 2.1 AA scan (no serious/critical issues) on 5 pages, 3D navigation and seat
  viewpoints, transition controls, A380 decks, mobile layout.
* `next build` succeeds; `eslint` 0 errors; `tsc` clean; `pip-audit`, `bandit -ll`,
  `npm audit --omit=dev` clean.

## Suggested next milestones

1. Run the backend suite on PostgreSQL in CI and fix anything dialect-specific.
2. Replace procedural airframes with optimised GLB assets (Draco/meshopt, KTX2 textures) behind the
   existing layout API.
3. Production deployment: Vercel (frontend, `BACKEND_URL`), container host for FastAPI, managed
   PostgreSQL with TLS, Redis-backed rate limiting, mail provider for resets, monitoring.
