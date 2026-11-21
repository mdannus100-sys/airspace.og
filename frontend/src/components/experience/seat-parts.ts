/**
 * Seat geometry per product, split into separately-instanced parts so individual parts can animate
 * (recline, lie-flat bed, tray table, privacy door).
 *
 * Seat-local space: origin on the floor at the FRONT-centre of the seat footprint; the footprint
 * extends aft along +z by the product's seat length; the passenger faces -z.
 */
import { BoxGeometry, BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type PartName = "shell" | "trim" | "base" | "back" | "legrest" | "screen" | "door" | "tray";
export type MaterialKey = "fabric" | "shell" | "trim" | "screen" | "tray" | "frame";

export interface PartSpec {
  name: PartName;
  geometry: BufferGeometry;
  material: MaterialKey;
  pivot: [number, number, number];
  /** receives the seat-status colour (fabric parts) */
  colorize: boolean;
  /** clickable for seat selection */
  pickable: boolean;
}

export interface PoseValues {
  recline: number;
  bed: number;
  tray: number;
  door: number;
}

export interface PartTransform {
  rx: number;
  dz: number;
}

export interface ProductParts {
  parts: PartSpec[];
  pose: (name: PartName, v: PoseValues) => PartTransform;
  features: { recline: boolean; bed: boolean; tray: boolean; door: boolean };
}

const rbox = (w: number, h: number, d: number, r: number, x: number, y: number, z: number) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)).translate(x, y, z);
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);
const merge = (geos: BufferGeometry[]) => {
  const g = mergeGeometries(geos.map((x) => x.toNonIndexed()), false);
  geos.forEach((x) => x.dispose());
  return g!;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function economyParts(w: number, pitch: number): ProductParts {
  const cw = w - 0.05;
  const backPivot: [number, number, number] = [0, 0.47, 0.55];
  const parts: PartSpec[] = [
    {
      name: "shell",
      material: "frame",
      pivot: [0, 0, 0],
      colorize: false,
      pickable: true,
      geometry: merge([
        box(0.045, 0.36, 0.06, -(w / 2 - 0.06), 0.18, 0.12),
        box(0.045, 0.36, 0.06, w / 2 - 0.06, 0.18, 0.12),
        box(0.045, 0.36, 0.06, -(w / 2 - 0.06), 0.18, 0.5),
        box(0.045, 0.36, 0.06, w / 2 - 0.06, 0.18, 0.5),
        box(cw - 0.04, 0.05, 0.46, 0, 0.37, 0.3),
        rbox(0.05, 0.06, 0.42, 0.02, -(w / 2 - 0.028), 0.63, 0.32),
        rbox(0.05, 0.06, 0.42, 0.02, w / 2 - 0.028, 0.63, 0.32),
      ]),
    },
    { name: "base", material: "fabric", pivot: [0, 0, 0], colorize: true, pickable: true, geometry: rbox(cw - 0.03, 0.11, 0.46, 0.035, 0, 0.45, 0.3) },
    {
      name: "back",
      material: "fabric",
      pivot: backPivot,
      colorize: true,
      pickable: true,
      geometry: merge([rbox(cw - 0.03, 0.76, 0.09, 0.035, 0, 0.38, 0), rbox(cw - 0.12, 0.2, 0.1, 0.04, 0, 0.74, -0.025)]),
    },
    { name: "screen", material: "screen", pivot: backPivot, colorize: false, pickable: false, geometry: box(0.26, 0.17, 0.012, 0, 0.58, 0.05) },
    // Tray table hinged on the back of the seat in front (folded = vertical against that seatback).
    { name: "tray", material: "tray", pivot: [0, 0.64, -pitch + 0.62], colorize: false, pickable: false, geometry: box(cw - 0.1, 0.014, 0.3, 0, 0, 0.15) },
  ];
  return {
    parts,
    features: { recline: true, bed: false, tray: true, door: false },
    pose: (name, v) => {
      if (name === "back" || name === "screen") return { rx: lerp(0.16, 0.42, v.recline), dz: 0 };
      if (name === "tray") return { rx: lerp(-Math.PI / 2, 0, v.tray), dz: 0 };
      return { rx: 0, dz: 0 };
    },
  };
}

interface PremiumDims {
  w: number;
  len: number;
  wallH: number;
  aisleSide: -1 | 1;
  door: boolean;
  first: boolean;
}

export function premiumParts({ w, len, wallH, aisleSide, door, first }: PremiumDims): ProductParts {
  const far = -aisleSide;
  const seatX = aisleSide * (first ? 0.08 : 0.06);
  const cushionW = first ? 0.68 : 0.6;
  const opening = first ? 0.78 : 0.62;
  const cushionZ = len - (first ? 0.62 : 0.5);
  const backPivot: [number, number, number] = [seatX, 0.5, cushionZ + 0.3];
  const legPivot: [number, number, number] = [seatX, 0.44, cushionZ - 0.29];
  const slide = first ? 0.6 : 0.5;

  const shellGeos = [
    box(0.06, wallH, len, far * (w / 2 - 0.03), wallH / 2, len / 2),
    box(0.06, wallH, len - opening, aisleSide * (w / 2 - 0.03), wallH / 2, opening + (len - opening) / 2),
    box(w, wallH, 0.06, 0, wallH / 2, len - 0.03),
    box(w - 0.12, first ? 1.3 : 1.15, 0.06, 0, (first ? 1.3 : 1.15) / 2, 0.03),
    rbox(first ? 0.34 : 0.27, 0.64, first ? 1.1 : 0.85, 0.03, far * (w / 2 - (first ? 0.23 : 0.19)), 0.32, cushionZ - 0.05),
    rbox(first ? 0.55 : 0.42, 0.4, first ? 0.5 : 0.38, 0.04, seatX - aisleSide * 0.04, 0.2, first ? 0.36 : 0.26),
  ];
  if (first) shellGeos.push(rbox(0.32, wallH - 0.05, 0.42, 0.02, far * (w / 2 - 0.22), (wallH - 0.05) / 2, 0.3));

  const parts: PartSpec[] = [
    { name: "shell", material: "shell", pivot: [0, 0, 0], colorize: false, pickable: true, geometry: merge(shellGeos) },
    {
      name: "trim",
      material: "trim",
      pivot: [0, 0, 0],
      colorize: false,
      pickable: false,
      geometry: merge([
        box(0.075, 0.025, len, far * (w / 2 - 0.03), wallH, len / 2),
        box(0.075, 0.025, len - opening, aisleSide * (w / 2 - 0.03), wallH, opening + (len - opening) / 2),
        box(w, 0.025, 0.075, 0, wallH, len - 0.03),
      ]),
    },
    { name: "base", material: "fabric", pivot: [seatX, 0.45, cushionZ], colorize: true, pickable: true, geometry: rbox(cushionW, 0.14, 0.58, 0.05, 0, 0, 0) },
    {
      name: "back",
      material: "fabric",
      pivot: backPivot,
      colorize: true,
      pickable: true,
      geometry: merge([rbox(cushionW, first ? 0.82 : 0.76, 0.13, 0.05, 0, (first ? 0.82 : 0.76) / 2, 0), rbox(cushionW - 0.12, 0.22, 0.1, 0.04, 0, first ? 0.86 : 0.8, -0.05)]),
    },
    { name: "legrest", material: "fabric", pivot: legPivot, colorize: true, pickable: false, geometry: rbox(cushionW - 0.04, 0.07, 0.42, 0.03, 0, 0, -0.21) },
    {
      name: "screen",
      material: "screen",
      pivot: [0, 0, 0],
      colorize: false,
      pickable: false,
      geometry: box(first ? 0.72 : 0.52, first ? 0.42 : 0.31, 0.015, seatX, first ? 0.98 : 0.86, 0.068),
    },
  ];
  if (door) {
    parts.push({
      name: "door",
      material: "shell",
      pivot: [0, 0, 0],
      colorize: false,
      pickable: false,
      geometry: box(0.04, wallH - 0.06, opening - 0.02, aisleSide * (w / 2 - 0.07), (wallH - 0.06) / 2, opening / 2),
    });
  }
  return {
    parts,
    features: { recline: true, bed: true, tray: false, door },
    pose: (name, v) => {
      const dz = -slide * v.bed;
      switch (name) {
        case "base":
          return { rx: 0, dz };
        case "back":
          return { rx: lerp(lerp(0.2, 0.5, v.recline), Math.PI / 2 - 0.06, v.bed), dz };
        case "legrest":
          return { rx: lerp(lerp(-1.25, -0.75, v.recline), 0, v.bed), dz };
        case "door":
          return { rx: 0, dz: (opening - 0.05) * v.door };
        default:
          return { rx: 0, dz: 0 };
      }
    },
  };
}

export function productParts(product: string, seatWidth: number, seatLength: number, pitch: number, aisleSide: -1 | 1): ProductParts {
  switch (product) {
    case "first-suite":
      return premiumParts({ w: seatWidth - 0.04, len: seatLength, wallH: 1.42, aisleSide, door: true, first: true });
    case "business-suite":
      return premiumParts({ w: seatWidth - 0.04, len: seatLength, wallH: 1.15, aisleSide, door: true, first: false });
    case "business-pod":
      return premiumParts({ w: seatWidth - 0.04, len: seatLength, wallH: 1.05, aisleSide, door: false, first: false });
    default:
      return economyParts(seatWidth, pitch);
  }
}
