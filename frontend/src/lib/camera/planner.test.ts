import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { B77W_FIXTURE as A } from "@/lib/aircraft/fixtures";
import { hullDistance, stationToZ } from "@/lib/aircraft/geometry";

import { NavModel, lookQuaternion, orientationAt, transitionDuration } from "./planner";

const nav = new NavModel(A);
const seat = (code: string) => {
  const s = A.seats.find((x) => x.code === code);
  if (!s) throw new Error(code);
  return s;
};
const samples = (path: ReturnType<NavModel["plan"]>, n = 160) =>
  Array.from({ length: n + 1 }, (_, i) => path.curve.getPointAt(i / n));

describe("shots", () => {
  it("places every interior shot inside the cabin volume", () => {
    for (const s of ["1A", "6D", "21E", "51K", "35A"]) {
      for (const type of ["seatFocus", "seated", "window"] as const) {
        const shot = nav.shot({ type, seat: seat(s) });
        expect(nav.insideCabin(shot.pose.position, "main", 0.05), `${type} ${s}`).toBe(true);
      }
    }
    for (const cabin of ["first", "business", "economy"] as const) {
      expect(nav.insideCabin(nav.shot({ type: "cabin", cabin }).pose.position, "main", 0.05)).toBe(true);
    }
  });

  it("cabin overview looks aft along the cabin", () => {
    const shot = nav.shot({ type: "cabin", cabin: "economy" });
    expect(shot.pose.target.z).toBeGreaterThan(shot.pose.position.z + 5);
  });

  it("seated view is at seated eye height and faces forward", () => {
    const shot = nav.shot({ type: "seated", seat: seat("30A") });
    expect(shot.pose.position.y).toBeCloseTo(1.12, 2);
    expect(shot.pose.target.z).toBeLessThan(shot.pose.position.z);
  });

  it("the exterior shot is outside the airframe", () => {
    const shot = nav.shot({ type: "exterior" });
    expect(nav.locate(shot.pose.position).kind).toBe("exterior");
    expect(nav.collidesOutside(shot.pose.position)).toBe(false);
  });
});

describe("interior routing", () => {
  it("travels along aisles and crosses between aisles at a door or section gap", () => {
    const from = nav.shot({ type: "seated", seat: seat("21A") });
    const to = nav.shot({ type: "seatFocus", seat: seat("40K") });
    const path = nav.plan({ pose: from.pose, place: from.place }, to);
    expect(path.kind).toBe("interior");
    const aisles = A.sections[2].aisles;
    const onAisle = (x: number) => aisles.some((a) => Math.abs(a - x) < 0.01);
    const pts = path.points;
    // the aisle-to-aisle hop: consecutive points on *different* aisles at the same station
    const crossing = pts.find(
      (p, i) => i > 0 && onAisle(p.x) && onAisle(pts[i - 1].x) && Math.abs(p.x - pts[i - 1].x) > 1 && Math.abs(p.z - pts[i - 1].z) < 0.01,
    );
    expect(crossing).toBeDefined();
    const doorZs = A.doors.map((d) => stationToZ(A, d.station));
    const gapZ = stationToZ(A, (A.sections[2].endStation + A.sections[3].startStation) / 2);
    expect([...doorZs, gapZ].some((z) => Math.abs(z - crossing!.z) < 0.01)).toBe(true);
    // apart from standing up / stepping out of the seat and the final approach, every waypoint is on an aisle
    for (const p of path.points.slice(2, -1)) expect(onAisle(p.x), p.toArray().join()).toBe(true);
  });

  it("never leaves the cabin volume", () => {
    const pairs: [string, string][] = [["1A", "51K"], ["12K", "20D"], ["33C", "35H"], ["2F", "6A"]];
    for (const [a, b] of pairs) {
      const from = nav.shot({ type: "seated", seat: seat(a) });
      const to = nav.shot({ type: "seated", seat: seat(b) });
      const path = nav.plan({ pose: from.pose, place: from.place }, to);
      for (const p of samples(path)) expect(nav.insideCabin(p, "main", 0.08), `${a}->${b} at ${p.toArray()}`).toBe(true);
    }
  });

  it("stays above seat-back height while travelling between rows", () => {
    const from = nav.shot({ type: "cabin", cabin: "economy" });
    const to = nav.shot({ type: "seatFocus", seat: seat("45E") });
    const path = nav.plan({ pose: from.pose, place: from.place }, to);
    for (const p of samples(path)) expect(p.y).toBeGreaterThan(1.3);
  });
});

describe("exterior and entry", () => {
  it("orbit arcs never intersect the airframe", () => {
    const from = nav.shot({ type: "exterior", azimuth: -2.3 });
    const to = nav.shot({ type: "exterior", azimuth: 1.4, elevation: 0.05 });
    const path = nav.plan({ pose: from.pose, place: from.place }, to);
    for (const p of samples(path)) expect(nav.collidesOutside(p, 0.5)).toBe(false);
  });

  it("enters through the window line of the chosen cabin without clipping elsewhere", () => {
    const from = nav.shot({ type: "exterior" });
    const to = nav.shot({ type: "cabin", cabin: "business" });
    const path = nav.plan({ pose: from.pose, place: from.place }, to);
    expect(path.kind).toBe("entry");
    const pts = samples(path, 400);
    const firstInside = pts.findIndex((p) => hullDistance(A, p.x, p.y, p.z) < 0);
    expect(firstInside).toBeGreaterThan(0);
    const crossing = pts[firstInside];
    // crossing happens on the side wall at window height, near the business cabin
    expect(Math.abs(crossing.y - 1.22)).toBeLessThan(0.6);
    const station = crossing.z + A.length / 2;
    expect(station).toBeGreaterThan(A.sections[1].startStation - 3);
    expect(station).toBeLessThan(A.sections[1].endStation + 3);
    // before the crossing the camera keeps clear of the wings and engines
    for (const p of pts.slice(0, firstInside)) {
      if (hullDistance(A, p.x, p.y, p.z) > 3) expect(nav.collidesOutside(p, 0.4)).toBe(false);
    }
    // after the crossing it never goes back outside
    for (const p of pts.slice(firstInside + 3)) expect(hullDistance(A, p.x, p.y, p.z)).toBeLessThan(0);
  });

  it("exit reverses an entry", () => {
    const from = nav.shot({ type: "seated", seat: seat("6A") });
    const to = nav.shot({ type: "exterior" });
    const path = nav.plan({ pose: from.pose, place: from.place }, to);
    expect(path.kind).toBe("exit");
    expect(path.points[path.points.length - 1].distanceTo(to.pose.position)).toBeLessThan(1e-6);
  });
});

describe("timing and orientation", () => {
  it("ordinary moves take 1–3 s; entering the aircraft is a longer, still bounded shot", () => {
    expect(transitionDuration({ length: 0.5, kind: "interior" })).toBe(1);
    expect(transitionDuration({ length: 12, kind: "interior" })).toBeGreaterThan(1.5);
    expect(transitionDuration({ length: 60, kind: "interior" })).toBe(3);
    expect(transitionDuration({ length: 150, kind: "entry" })).toBeLessThanOrEqual(4.6);
    expect(transitionDuration({ length: 150, kind: "entry" }, true)).toBe(0);
  });

  it("starts and ends exactly at the requested orientations", () => {
    const from = nav.shot({ type: "cabin", cabin: "business" });
    const to = nav.shot({ type: "seatFocus", seat: seat("9K") });
    const path = nav.plan({ pose: from.pose, place: from.place }, to);
    const q0 = lookQuaternion(from.pose.position, from.pose.target);
    const q1 = lookQuaternion(to.pose.position, to.pose.target);
    expect(orientationAt(path, 0, q0, q1).angleTo(q0)).toBeLessThan(1e-3);
    expect(orientationAt(path, 1, q0, q1).angleTo(q1)).toBeLessThan(1e-3);
    // no sudden flips between consecutive frames
    let prev = orientationAt(path, 0, q0, q1, new Quaternion());
    for (let i = 1; i <= 120; i++) {
      const q = orientationAt(path, i / 120, q0, q1, new Quaternion());
      expect(q.angleTo(prev)).toBeLessThan(0.2);
      prev = q;
    }
  });

  it("clamps out-of-bounds interior points", () => {
    const p = nav.clampInterior(new Vector3(9, 9, 0), "main");
    expect(nav.insideCabin(p, "main")).toBe(true);
  });
});
