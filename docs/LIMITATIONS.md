# Limitations (honest status)

## 3D assets
* **No photoreal Blender/GLB models exist in this repository.** All four aircraft are procedural
  three.js geometry generated at runtime from each type's published dimensions and the cabin layout:
  recognisable proportions, livery, engines, wings, windows and furnished cabins — but stylised, not
  photographic. Seats are built from rounded primitives.
* Consequently there is no Draco/meshopt compression or texture pipeline yet. A GLB pipeline would slot
  into `components/experience/exterior.tsx` / `seats.tsx` (load with `useGLTF`, keep the instanced
  seat transforms and the layout API unchanged).
* Distinctive type details are simplified: one generic winglet treatment, no landing gear (aircraft are
  shown in flight above a cloud deck), no cockpit interior, galleys or lavatories, A380 upper-deck
  cross-section approximated by an ellipse.
* Lie-flat bed conversion slightly intersects the suite's rear wall at full extension.
* Clouds and daylight are an illustrative procedural shader, not volumetric clouds.

## Experience
* The cabin interior can only be reached through the window line on the side the camera is on (doors do
  not open); this is a deliberate cinematic "dissolve" rather than a boarding animation.
* Headless/software-rendered WebGL (e.g. CI) is slow; the e2e suite uses reduced motion and a smaller
  viewport for 3D tests, and drives seat selection through the 2D map.
* The decorative homepage 3D hero is disabled on small screens and when reduced motion is requested.

## Booking & data
* Fictional schedule: 28 routes, ~6,000 flights over 120 days from the seed date. Re-run
  `python -m app.seed --reset` to roll the window forward.
* Fares are deterministic fictional formulas; taxes are illustrative constants.
* Seat holds are required; there is no auto-assign or "skip seat selection".
* Max 9 passengers, adults only; no infants/children pricing.

## Platform
* Local development uses SQLite (no PostgreSQL available in the build environment). The backend
  suite passes on SQLite; the PostgreSQL run is configured in CI but was not executed here.
* Deployment uses the Render free plan (`render.yaml`): services sleep after 15 idle minutes (the
  first visit then takes about a minute) and the free database expires 30 days after creation.
* See `docs/SECURITY.md` → *Known gaps* for security items outstanding before any real-data use.
