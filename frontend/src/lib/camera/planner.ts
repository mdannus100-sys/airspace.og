/**
 * Cinematic camera path planning.
 *
 * The user picks *where* to go; this module decides *how* the camera travels there:
 *  - interior moves are routed along aisles and cross between aisles only at doors / section gaps,
 *  - exterior moves follow an orbit arc and are pushed clear of the fuselage, wings and engines,
 *  - exterior↔interior moves pass through the window line of the chosen cabin,
 *  - every sampled point is validated against simple collision volumes.
 * Pure maths on three.js vectors — no rendering — so it is unit-tested in Vitest.
 */
import { CatmullRomCurve3, Matrix4, Quaternion, Vector3 } from "three";

import {
  WINDOW_HEIGHT_ABOVE_FLOOR,
  ceilingY,
  crossingStations,
  deckById,
  hullDistance,
  insideWing,
  nearestAisle,
  productLength,
  sectionAt,
  sectionsOf,
  smoothstep,
  stationToZ,
  wallX,
  zToStation,
} from "@/lib/aircraft/geometry";
import type { AircraftDetail, Cabin, SeatLayout } from "@/lib/types";

export type Place = { kind: "exterior" } | { kind: "interior"; deck: string };

export interface Pose {
  position: Vector3;
  target: Vector3;
}

export interface Shot {
  pose: Pose;
  place: Place;
  /** Allowed free-look range once the camera arrives (radians). */
  look: { yaw: number; pitch: number };
  fov: number;
}

export type ShotRequest =
  | { type: "exterior"; azimuth?: number; elevation?: number; radius?: number }
  | { type: "cabin"; cabin: Cabin }
  | { type: "seatFocus"; seat: SeatLayout }
  | { type: "seated"; seat: SeatLayout }
  | { type: "window"; seat: SeatLayout };

export interface PlannedPath {
  curve: CatmullRomCurve3;
  points: Vector3[];
  length: number;
  kind: "interior" | "exterior" | "entry" | "exit";
}

export const STANDING_EYE = 1.62;
export const SEATED_EYE = { economy: 1.12, business: 1.05, first: 1.05 } as const;
export const DEFAULT_ORBIT = { azimuth: -2.25, elevation: 0.2 };

/**
 * A seat's ``station`` is the FRONT edge of its footprint, which extends aft by the product's seat
 * length. The seated eye sits just ahead of the backrest.
 */
export function seatedEyeOffset(cabin: Cabin, seatLength: number): number {
  return cabin === "economy" ? 0.4 : seatLength * 0.76;
}

const up = new Vector3(0, 1, 0);

export function orbitPosition(a: AircraftDetail, azimuth: number, elevation: number, radius: number): Vector3 {
  const c = orbitCenter(a);
  return new Vector3(
    c.x + radius * Math.sin(azimuth) * Math.cos(elevation),
    c.y + radius * Math.sin(elevation),
    c.z + radius * Math.cos(azimuth) * Math.cos(elevation),
  );
}

export function orbitCenter(a: AircraftDetail): Vector3 {
  return new Vector3(0, a.floorOffset, 0);
}

export function defaultOrbitRadius(a: AircraftDetail) {
  return Math.max(a.length, a.wingspan) * 1.05;
}

export function minOrbitRadius(a: AircraftDetail) {
  return Math.max(a.length, a.wingspan) * 0.62;
}

export function lookQuaternion(position: Vector3, target: Vector3, out = new Quaternion()): Quaternion {
  const m = new Matrix4().lookAt(position, target, up);
  return out.setFromRotationMatrix(m);
}

export class NavModel {
  constructor(readonly aircraft: AircraftDetail) {}

  // ------------------------------------------------------------------ shots

  shot(req: ShotRequest): Shot {
    const a = this.aircraft;
    switch (req.type) {
      case "exterior": {
        const radius = req.radius ?? defaultOrbitRadius(a);
        const position = orbitPosition(a, req.azimuth ?? DEFAULT_ORBIT.azimuth, req.elevation ?? DEFAULT_ORBIT.elevation, radius);
        return { pose: { position, target: orbitCenter(a) }, place: { kind: "exterior" }, look: { yaw: 0, pitch: 0 }, fov: 38 };
      }
      case "cabin": {
        const sections = sectionsOf(a, req.cabin);
        if (!sections.length) throw new Error(`cabin ${req.cabin} not on ${a.code}`);
        const sec = sections[0];
        const deck = deckById(a, sec.deck);
        const aisle = sec.aisles[0] ?? 0;
        const span = sections.filter((s) => s.deck === sec.deck).reduce((m, s) => Math.max(m, s.endStation), sec.endStation) - sec.startStation;
        const stand = sec.startStation - 1.0;
        const position = new Vector3(aisle, deck.floorY + STANDING_EYE + 0.05, stationToZ(a, stand));
        const target = new Vector3(aisle * 0.4, deck.floorY + 0.95, stationToZ(a, sec.startStation + Math.min(span * 0.55, 14)));
        return { pose: { position, target }, place: { kind: "interior", deck: deck.id }, look: { yaw: Math.PI, pitch: 0.6 }, fov: 62 };
      }
      case "seatFocus": {
        const { seat } = req;
        const sec = a.sections[seat.section];
        const deck = deckById(a, seat.deck);
        const aisle = nearestAisle(sec, seat.x);
        const len = productLength(a, sec);
        const forward = Math.max(1.05, len * 0.85);
        const lateral = Math.sign(seat.x - aisle) * Math.min(0.18, Math.abs(seat.x - aisle) * 0.3);
        const position = new Vector3(aisle + lateral, deck.floorY + 1.58, stationToZ(a, seat.station - forward));
        const target = new Vector3(seat.x, deck.floorY + 0.62, stationToZ(a, seat.station + len * 0.55));
        return { pose: { position, target }, place: { kind: "interior", deck: deck.id }, look: { yaw: 1.2, pitch: 0.5 }, fov: 58 };
      }
      case "seated": {
        const { seat } = req;
        const sec = a.sections[seat.section];
        const deck = deckById(a, seat.deck);
        const len = productLength(a, sec);
        const eye = deck.floorY + SEATED_EYE[seat.cabin];
        const back = seatedEyeOffset(seat.cabin, len);
        const position = new Vector3(seat.x, eye, stationToZ(a, seat.station + back));
        // Look slightly down so the seatback screen and tray table ahead are in frame.
        const target = new Vector3(seat.x, eye - 0.75, stationToZ(a, seat.station - 4));
        return { pose: { position, target }, place: { kind: "interior", deck: deck.id }, look: { yaw: Math.PI, pitch: 0.95 }, fov: 66 };
      }
      case "window": {
        const { seat } = req;
        const sec = a.sections[seat.section];
        const deck = deckById(a, seat.deck);
        const len = productLength(a, sec);
        const side = seat.x < 0 ? -1 : 1;
        const eye = deck.floorY + SEATED_EYE[seat.cabin];
        const windowY = deck.floorY + WINDOW_HEIGHT_ABOVE_FLOOR + 0.05;
        const wall = wallX(a, deck, windowY);
        const lean = seat.position === "window" ? 0.22 : 0.05;
        const back = seatedEyeOffset(seat.cabin, len) - 0.08;
        const position = new Vector3(seat.x + side * lean, eye, stationToZ(a, seat.station + back));
        const target = new Vector3(side * (wall + 2), windowY - 0.05, stationToZ(a, seat.station - 0.25));
        return { pose: { position, target }, place: { kind: "interior", deck: deck.id }, look: { yaw: 1.1, pitch: 0.6 }, fov: 60 };
      }
    }
  }

  // ------------------------------------------------------------------ queries

  locate(p: Vector3): Place {
    const a = this.aircraft;
    if (hullDistance(a, p.x, p.y, p.z) > -0.15) return { kind: "exterior" };
    const decks = [...a.decks].sort((d1, d2) => d2.floorY - d1.floorY);
    const deck = decks.find((d) => p.y >= d.floorY - 0.05) ?? decks[decks.length - 1];
    return { kind: "interior", deck: deck.id };
  }

  /** Collision test for the exterior: fuselage (with clearance), wings and engines. */
  collidesOutside(p: Vector3, clearance = 1.2): boolean {
    const a = this.aircraft;
    if (p.y < a.floorOffset - a.fuselageHeight / 2 - 9) return true; // keep well above the cloud deck
    return hullDistance(a, p.x, p.y, p.z) < clearance || insideWing(a, p.x, p.y, p.z, clearance * 0.6);
  }

  /** Push a point out of the aircraft's collision volumes. */
  pushOutside(p: Vector3, clearance = 1.6): Vector3 {
    const a = this.aircraft;
    const out = p.clone();
    for (let i = 0; i < 24 && this.collidesOutside(out, clearance); i++) {
      if (insideWing(a, out.x, out.y, out.z, clearance * 0.6)) {
        out.y += 0.9; // rise above the wing rather than dive under the engines
      } else {
        const dir = new Vector3(out.x, out.y - a.floorOffset, 0);
        if (dir.lengthSq() < 1e-4) dir.set(-1, 0.3, 0);
        out.addScaledVector(dir.normalize(), 0.8);
      }
    }
    return out;
  }

  /** Keep an interior camera inside the cabin volume of its deck. */
  clampInterior(p: Vector3, deckId: string): Vector3 {
    const a = this.aircraft;
    const deck = deckById(a, deckId);
    const out = p.clone();
    const floorMin = deck.floorY + 0.45;
    const ceilMax = ceilingY(deck) - 0.22;
    out.y = Math.min(Math.max(out.y, floorMin), ceilMax);
    const limit = Math.max(0.3, wallX(a, deck, out.y) - 0.18);
    out.x = Math.min(Math.max(out.x, -limit), limit);
    const zMin = stationToZ(a, deck.startStation - 0.4);
    const zMax = stationToZ(a, deck.endStation + 0.2);
    out.z = Math.min(Math.max(out.z, zMin), zMax);
    return out;
  }

  insideCabin(p: Vector3, deckId: string, tolerance = 0.02): boolean {
    return this.clampInterior(p, deckId).distanceTo(p) <= tolerance;
  }

  // ------------------------------------------------------------------ planning

  plan(from: { pose: Pose; place: Place }, to: Shot): PlannedPath {
    const fp = from.pose.position.clone();
    const tp = to.pose.position.clone();
    let points: Vector3[];
    let kind: PlannedPath["kind"];

    if (from.place.kind === "exterior" && to.place.kind === "exterior") {
      points = this.exteriorArc(fp, tp);
      kind = "exterior";
    } else if (from.place.kind === "exterior" && to.place.kind === "interior") {
      const entry = this.entryPoints(fp, to);
      points = [...this.exteriorApproach(fp, entry.outside), entry.window, ...this.interiorRoute(entry.inside, to.place.deck, tp, to.place.deck)];
      kind = "entry";
    } else if (from.place.kind === "interior" && to.place.kind === "exterior") {
      const exit = this.entryPoints(tp, { ...to, pose: from.pose, place: from.place });
      points = [
        ...this.interiorRoute(fp, from.place.deck, exit.inside, from.place.deck),
        exit.window,
        ...this.exteriorApproach(tp, exit.outside).reverse(),
      ];
      kind = "exit";
    } else {
      const fromDeck = (from.place as { deck: string }).deck;
      const toDeck = (to.place as { deck: string }).deck;
      points = this.interiorRoute(fp, fromDeck, tp, toDeck);
      kind = "interior";
    }

    points = dedupe(points);
    if (points.length === 1) points.push(points[0].clone().add(new Vector3(0, 0.001, 0)));
    const curve = new CatmullRomCurve3(points, false, "centripetal", 0.5);
    return { curve, points, length: curve.getLength(), kind };
  }

  /** Exterior waypoints: through the window line of the destination cabin, on the port side. */
  private entryPoints(exteriorPos: Vector3, interior: Shot) {
    const a = this.aircraft;
    const deck = deckById(a, (interior.place as { deck: string }).deck);
    const station = Math.min(Math.max(zToStation(a, interior.pose.position.z), deck.startStation + 1.5), deck.endStation - 1.5);
    const z = stationToZ(a, station);
    const windowY = deck.floorY + WINDOW_HEIGHT_ABOVE_FLOOR;
    const side = exteriorPos.x > 4 && Math.abs(exteriorPos.x) > Math.abs(exteriorPos.z) ? 1 : -1;
    const along = Math.sign(exteriorPos.z - z) || -1;
    const halfW = a.fuselageWidth / 2;
    const outside = this.pushOutside(new Vector3(side * (halfW + 10), windowY + 2.5, z + along * 9), 2);
    const window = new Vector3(side * (halfW + 1.8), windowY, z);
    const inside = new Vector3(side * (wallX(a, deck, windowY) - 0.55), deck.floorY + STANDING_EYE, z);
    return { outside, window, inside };
  }

  private exteriorArc(from: Vector3, to: Vector3): Vector3[] {
    const a = this.aircraft;
    const c = orbitCenter(a);
    const sph = (p: Vector3) => {
      const v = p.clone().sub(c);
      const r = v.length();
      return { r, az: Math.atan2(v.x, v.z), el: Math.asin(Math.min(1, Math.max(-1, v.y / r))) };
    };
    const s0 = sph(from);
    const s1 = sph(to);
    let dAz = s1.az - s0.az;
    if (dAz > Math.PI) dAz -= 2 * Math.PI;
    if (dAz < -Math.PI) dAz += 2 * Math.PI;
    const steps = Math.max(2, Math.ceil(Math.abs(dAz) / 0.35));
    const pts: Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const r = Math.max(minOrbitRadius(a), s0.r + (s1.r - s0.r) * t);
      pts.push(this.pushOutside(orbitPosition(a, s0.az + dAz * t, s0.el + (s1.el - s0.el) * t, r)));
    }
    pts[0] = from.clone();
    pts[pts.length - 1] = to.clone();
    return pts;
  }

  /** Exterior approach from an orbit pose to just outside the fuselage, avoiding the airframe. */
  private exteriorApproach(from: Vector3, outside: Vector3): Vector3[] {
    const pts = [from.clone(), outside.clone()];
    for (let pass = 0; pass < 4; pass++) {
      let inserted = false;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        for (let k = 1; k < 10; k++) {
          const p = a.clone().lerp(b, k / 10);
          if (this.collidesOutside(p, 1.4)) {
            pts.splice(i + 1, 0, this.pushOutside(a.clone().lerp(b, 0.5), 3));
            inserted = true;
            break;
          }
        }
        if (inserted) break;
      }
      if (!inserted) break;
    }
    return pts;
  }

  /** Aisle-constrained route between two interior points (handles deck changes via the stairs). */
  interiorRoute(from: Vector3, fromDeck: string, to: Vector3, toDeck: string): Vector3[] {
    const a = this.aircraft;
    if (fromDeck !== toDeck && a.stairsStation != null) {
      const stairsZ = stationToZ(a, a.stairsStation);
      const d0 = deckById(a, fromDeck);
      const d1 = deckById(a, toDeck);
      const bottom = new Vector3(0, d0.floorY + STANDING_EYE, stairsZ);
      const top = new Vector3(0, d1.floorY + STANDING_EYE, stairsZ + (d1.floorY > d0.floorY ? 1.6 : -1.6));
      return [...this.sameDeckRoute(from, fromDeck, bottom), top, ...this.sameDeckRoute(top, toDeck, to).slice(1)];
    }
    return this.sameDeckRoute(from, fromDeck, to);
  }

  private sameDeckRoute(from: Vector3, deckId: string, to: Vector3): Vector3[] {
    const a = this.aircraft;
    const deck = deckById(a, deckId);
    const eye = deck.floorY + STANDING_EYE;
    const fs = zToStation(a, from.z);
    const ts = zToStation(a, to.z);
    const fromSec = sectionAt(a, deckId, fs);
    const toSec = sectionAt(a, deckId, ts);
    const fallbackAisles = (toSec ?? fromSec ?? a.sections.find((s) => s.deck === deckId))?.aisles ?? [0];
    const a1 = nearestAisle(fromSec, from.x, fallbackAisles);
    const a2 = nearestAisle(toSec, to.x, fallbackAisles);

    const pts: Vector3[] = [from.clone()];
    if (from.y < eye - 0.25 && Math.abs(from.x - a1) > 0.3) pts.push(new Vector3(from.x, eye, from.z)); // stand up first
    if (Math.abs(from.x - a1) > 0.25) pts.push(new Vector3(a1, eye, from.z));

    if (Math.abs(a1 - a2) > 0.2) {
      const lo = Math.min(fs, ts) - 5;
      const hi = Math.max(fs, ts) + 5;
      const mid = (fs + ts) / 2;
      const crossing = crossingStations(a, deckId)
        .filter((c) => c >= lo && c <= hi)
        .sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid))[0];
      const cz = crossing != null ? stationToZ(a, crossing) : (from.z + to.z) / 2;
      const crossY = crossing != null ? eye : eye + 0.1; // without a crossing zone, glide just above seat tops
      pts.push(new Vector3(a1, eye, cz), new Vector3(a2, crossY, cz));
    }
    if (Math.abs(to.x - a2) > 0.25 || Math.abs(to.y - eye) > 0.3) pts.push(new Vector3(a2, eye, to.z + (ts > fs ? -0.6 : 0.6)));
    pts.push(to.clone());
    return pts.map((p) => this.clampInterior(p, deckId));
  }
}

function dedupe(points: Vector3[]): Vector3[] {
  const out: Vector3[] = [];
  for (const p of points) {
    if (!out.length || out[out.length - 1].distanceTo(p) > 0.08) out.push(p);
  }
  return out;
}

/** Ordinary moves take ~1–3 s scaled by distance; entering/leaving the aircraft is a longer "shot". */
export function transitionDuration(path: Pick<PlannedPath, "length" | "kind">, reducedMotion = false): number {
  if (reducedMotion) return 0;
  if (path.kind === "entry" || path.kind === "exit") return Math.min(4.6, Math.max(3.2, 2.6 + path.length * 0.012));
  if (path.kind === "exterior") return Math.min(3, Math.max(1.4, 0.9 + path.length * 0.012));
  return Math.min(3, Math.max(1, 0.85 + path.length * 0.07));
}

/**
 * Orientation along a path: start orientation → look along the direction of travel → final orientation.
 * Short hops (e.g. seat → window) blend directly to avoid needless swinging.
 */
export function orientationAt(
  path: PlannedPath,
  u: number,
  q0: Quaternion,
  q1: Quaternion,
  out = new Quaternion(),
): Quaternion {
  if (path.length < 2.5) return out.copy(q0).slerp(q1, smoothstep(0, 1, u));
  const pos = path.curve.getPointAt(Math.min(1, Math.max(0, u)));
  const ahead = path.curve.getPointAt(Math.min(1, u + 0.07));
  ahead.y = pos.y + (ahead.y - pos.y) * 0.4; // keep the horizon calm
  const travel = ahead.distanceTo(pos) > 0.05 ? lookQuaternion(pos, ahead) : q1.clone();
  out.copy(travel).slerp(q0, 1 - smoothstep(0, 0.32, u));
  return out.slerp(q1, smoothstep(0.58, 1, u));
}
