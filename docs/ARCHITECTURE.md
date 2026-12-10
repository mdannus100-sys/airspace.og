# Architecture

```
Browser ──HTTPS──▶ Next.js ──/api/* rewrite + proxy secret──▶ FastAPI ──TLS──▶ PostgreSQL
   │  nonce CSP, same-origin only           │ sessions, CSRF, rate limits    │ partial unique index,
   │  HttpOnly session cookie (first-party)  │ pricing, holds, audit          │ row locks, two DB roles
```

* **One origin for the browser.** Next.js rewrites `/api/*` to FastAPI, so the session cookie is
  first-party (`SameSite=Lax`, `HttpOnly`, `Secure`, `__Host-` prefix in production) and CORS
  credentials are never needed. CORS is still configured with an explicit allow-list.
* **API reachable only through the website.** In production the Next.js proxy adds a shared secret
  (`API_PROXY_SECRET` = `ASO_PROXY_SECRET`) and the client IP to every `/api/*` request; the API
  answers 404 to anything without the secret (except `/api/health`) and rate-limits on that IP.
* **Layout data drives everything.** `backend/app/aircraft.py` defines each aircraft's decks, cabin
  sections (rows, seat groups, pitch, seat width, product) and doors. The API computes seat
  coordinates and window/middle/aisle classification once; the frontend builds the 3D cabin, the 2D
  seat map and the camera navigation model from that same payload. Prices and availability are
  computed on the server only.

## Booking lifecycle

1. `POST /api/bookings` (with `Idempotency-Key`) validates trip shape, flights, cabin, seat codes and
   passenger names, then in **one transaction**: locks the flight rows (`SELECT … FOR UPDATE`, id
   order), lazily materialises fictional occupancy, releases expired holds on the requested seats,
   checks availability, prices the booking server-side and inserts `held` seat assignments.
   The partial unique index `uq_seat_active_per_flight (flight_id, seat_code) WHERE active` makes a
   double-booking impossible even if two transactions race; the loser gets HTTP 409.
2. Holds last 15 minutes. `POST /api/bookings/{id}/confirm` (idempotent, requires
   `acceptDemoTerms: true`, accepts no payment data) flips holds to `confirmed`. Expired holds are
   marked `expired` and their seats released.
3. `POST /api/bookings/{id}/cancel` releases seats before departure. Every transition writes a
   `booking_events` audit row (no personal data).

## Camera engine

`frontend/src/lib/camera/planner.ts` is pure maths (unit-tested):

* **Shots** – exterior orbit, cabin overview (looking aft along the aisle), seat focus (3/4 view from
  the aisle), seated eye-point, window view.
* **Routing** – interior moves follow aisles, change aisles only at door zones or section gaps, climb
  the A380 forward stairs between decks, and are clamped to the cabin volume. Exterior arcs and
  approaches are pushed clear of the fuselage, wing and engine collision volumes. Entering the
  aircraft passes through the window line of the chosen cabin while the skin dissolves (no clipping).
* **Motion** – centripetal Catmull-Rom splines, GSAP `power2/3.inOut` easing, orientation blended
  start → direction-of-travel → destination with quaternion slerp; 1–3 s for ordinary moves, ≤4.6 s
  for entry/exit; transitions are interruptible and, when long, pausable/reversible/skippable.
* **Reduced motion** – honours `prefers-reduced-motion` (toggleable): cuts with a short cross-fade,
  no auto-orbit, slowed clouds.

## Rendering

Procedural geometry generated at runtime from the aircraft spec: elliptical-section fuselage with
nose/tail taper and livery vertex colours; NACA-profiled swept wings, tailplane and fin; lathe-turned
nacelles with spinning fans; instanced windows. Interiors: curved sidewalls, carpet, aisle runners,
bins, mood-lit coves, bulkheads, door panels and window panes that sample the same sky/cloud shader as
the background dome. Seats are `InstancedMesh`es per part (shell, cushion, back, leg-rest, screen,
door, tray) so a 484-seat A380 cabin costs a few dozen draw calls; the focused seat's parts animate
(recline, lie-flat, tray, privacy door). `PerformanceMonitor` adapts DPR; the 2D map is the fallback.
