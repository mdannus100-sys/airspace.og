/**
 * Shared aircraft geometry helpers (pure functions, no rendering).
 *
 * World space == aircraft space:
 *   z = station - length / 2  (nose at -L/2, forward is -z)
 *   x = seat x (negative = port/left = seat "A" side)
 *   y = height above the main-deck floor
 */
import type { AircraftDetail, Cabin, Deck, Section } from "@/lib/types";

export const WALL_THICKNESS = 0.1;
export const DADO_HEIGHT = 0.55;
export const WINDOW_HEIGHT_ABOVE_FLOOR = 1.22;

export interface Hull {
  length: number;
  halfW: number;
  halfH: number;
  centerY: number;
}

export function hullOf(a: AircraftDetail): Hull {
  return { length: a.length, halfW: a.fuselageWidth / 2, halfH: a.fuselageHeight / 2, centerY: a.floorOffset };
}

export const stationToZ = (a: { length: number }, s: number) => s - a.length / 2;
export const zToStation = (a: { length: number }, z: number) => z + a.length / 2;

export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function noseLength(a: AircraftDetail) {
  return 1.5 * a.fuselageWidth;
}

/** A point on the exterior skin at station s and angle theta (0 = starboard, PI/2 = crown). */
export function skinPoint(a: AircraftDetail, s: number, theta: number) {
  const { scale, dy } = profileAt(a, s);
  const hw = (a.fuselageWidth / 2) * scale;
  const hh = (a.fuselageHeight / 2) * scale;
  const x = Math.cos(theta) * hw;
  const y = a.floorOffset + dy + Math.sin(theta) * hh;
  const nx = Math.cos(theta) / Math.max(hw, 0.01);
  const ny = Math.sin(theta) / Math.max(hh, 0.01);
  const len = Math.hypot(nx, ny) || 1;
  return { x, y, z: stationToZ(a, s), nx: nx / len, ny: ny / len };
}

/** Skin angle on the given side (-1 port, +1 starboard) at which the skin reaches height y. */
export function skinThetaAtHeight(a: AircraftDetail, s: number, y: number, side: -1 | 1) {
  const { scale, dy } = profileAt(a, s);
  const hh = (a.fuselageHeight / 2) * scale;
  const k = Math.max(-0.999, Math.min(0.999, (y - a.floorOffset - dy) / Math.max(hh, 0.01)));
  const t = Math.asin(k);
  return side === 1 ? t : Math.PI - t;
}

export function tailStart(a: AircraftDetail) {
  return a.length - 2.75 * a.fuselageWidth;
}

/** Cross-section scale (0..1) and vertical centre offset of the fuselage at a station. */
export function profileAt(a: AircraftDetail, s: number): { scale: number; dy: number } {
  const halfH = a.fuselageHeight / 2;
  const nose = noseLength(a);
  const tail = tailStart(a);
  if (s <= 0 || s >= a.length) return { scale: 0, dy: 0 };
  if (s < nose) {
    const t = s / nose;
    return { scale: Math.pow(1 - (1 - t) * (1 - t), 0.55), dy: -0.22 * halfH * (1 - t) * (1 - t) };
  }
  if (s > tail) {
    const t = (s - tail) / (a.length - tail);
    return { scale: 1 - 0.86 * smoothstep(0, 1, t), dy: halfH * 0.6 * Math.pow(t, 1.5) };
  }
  return { scale: 1, dy: 0 };
}

/** Signed distance (m, approximate) from a point to the fuselage skin. Positive = outside. */
export function hullDistance(a: AircraftDetail, x: number, y: number, z: number): number {
  const s = zToStation(a, z);
  if (s < 0) return Math.hypot(-s, Math.max(0, Math.abs(y - a.floorOffset) - 0.5), Math.abs(x));
  if (s > a.length) return Math.hypot(s - a.length, x, Math.max(0, Math.abs(y - a.floorOffset) - 1));
  const { scale, dy } = profileAt(a, s);
  const ax = Math.max(0.05, (a.fuselageWidth / 2) * scale);
  const ay = Math.max(0.05, (a.fuselageHeight / 2) * scale);
  const rho = Math.hypot(x / ax, (y - (a.floorOffset + dy)) / ay);
  return (rho - 1) * Math.min(ax, ay);
}

export function deckById(a: AircraftDetail, id: string): Deck {
  const d = a.decks.find((deck) => deck.id === id);
  if (!d) throw new Error(`unknown deck ${id}`);
  return d;
}

export function ceilingY(deck: Deck) {
  return deck.floorY + deck.ceilingHeight;
}

/** Half-width of the inner cabin shell (an inset ellipse) at height y. */
export function innerHalfWidthAt(a: AircraftDetail, y: number): number {
  const hw = a.fuselageWidth / 2 - WALL_THICKNESS;
  const hh = a.fuselageHeight / 2 - WALL_THICKNESS;
  const dy = y - a.floorOffset;
  if (Math.abs(dy) >= hh) return 0;
  return hw * Math.sqrt(1 - (dy / hh) * (dy / hh));
}

/** Sidewall x at height y on a deck: vertical dado panel up to DADO_HEIGHT, curved shell above. */
export function wallX(a: AircraftDetail, deck: Deck, y: number): number {
  const dadoTop = deck.floorY + DADO_HEIGHT;
  return innerHalfWidthAt(a, Math.max(y, dadoTop));
}

export function sectionsOf(a: AircraftDetail, cabin: Cabin): Section[] {
  return a.sections.filter((s) => s.cabin === cabin);
}

export function sectionAt(a: AircraftDetail, deck: string, station: number): Section | undefined {
  return a.sections.find(
    (s) => s.deck === deck && station >= s.startStation - 0.6 && station <= s.endStation + 0.4,
  );
}

export function productLength(a: AircraftDetail, section: Section) {
  return a.products[section.product]?.seatLength ?? 0.75;
}

export function nearestAisle(section: Section | undefined, x: number, fallback: number[] = [0]): number {
  const aisles = section?.aisles.length ? section.aisles : fallback;
  return aisles.reduce((best, a) => (Math.abs(a - x) < Math.abs(best - x) ? a : best), aisles[0]);
}

/** Stations where it's natural to cross between aisles: doors and the gaps between sections. */
export function crossingStations(a: AircraftDetail, deck: string): number[] {
  const doors = a.doors.filter((d) => d.deck === deck).map((d) => d.station);
  const secs = a.sections.filter((s) => s.deck === deck).sort((p, q) => p.startStation - q.startStation);
  const gaps: number[] = [];
  for (let i = 0; i < secs.length - 1; i++) gaps.push((secs[i].endStation + secs[i + 1].startStation) / 2);
  const d = deckById(a, deck);
  return [...doors, ...gaps]
    .filter((s) => s > d.startStation + 0.3 && s < d.endStation - 0.3)
    .sort((p, q) => p - q);
}

/** Window stations for a deck, skipping door cut-outs. */
export function windowStations(a: AircraftDetail, deck: Deck, pitch = 0.53): number[] {
  const doors = a.doors.filter((d) => d.deck === deck.id).map((d) => d.station);
  const out: number[] = [];
  for (let s = deck.startStation + 0.6; s < deck.endStation - 0.4; s += pitch) {
    if (doors.every((d) => Math.abs(d - s) > 0.75)) out.push(Number(s.toFixed(3)));
  }
  return out;
}

export interface WingPlanform {
  rootStation: number;
  rootChord: number;
  tipChord: number;
  halfSpan: number;
  sweep: number; // radians (leading edge)
  y: number;
  dihedral: number; // radians
}

export function wingOf(a: AircraftDetail): WingPlanform {
  const rootChord = a.length * (a.engines === 4 ? 0.24 : 0.19);
  return {
    rootStation: a.wingRootStation,
    rootChord,
    tipChord: rootChord * 0.2,
    halfSpan: a.wingspan / 2,
    sweep: (a.wingSweepDeg * Math.PI) / 180,
    y: a.floorOffset - a.fuselageHeight * 0.3,
    dihedral: (6 * Math.PI) / 180,
  };
}

/** Is (x, y, z) inside the wing slab (plus margin)? Includes a generous engine envelope below. */
export function insideWing(a: AircraftDetail, x: number, y: number, z: number, margin = 0): boolean {
  const w = wingOf(a);
  const ax = Math.abs(x);
  if (ax < a.fuselageWidth / 2 - 0.2 || ax > w.halfSpan + margin) return false;
  const span = (ax - a.fuselageWidth / 2) / (w.halfSpan - a.fuselageWidth / 2);
  const le = w.rootStation + Math.tan(w.sweep) * (ax - a.fuselageWidth / 2);
  const chord = w.rootChord + (w.tipChord - w.rootChord) * Math.max(0, span);
  const s = zToStation(a, z);
  if (s < le - margin || s > le + chord + margin) return false;
  const wy = w.y + Math.tan(w.dihedral) * (ax - a.fuselageWidth / 2);
  const below = span < 0.55 ? 2.6 : 0.5; // engines hang under the inner wing
  return y > wy - below - margin && y < wy + 0.5 + margin;
}
