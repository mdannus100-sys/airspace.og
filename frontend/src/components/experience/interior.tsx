"use client";

/**
 * Procedural cabin interior for every deck: carpeted floor with aisle runners, curved sidewalls,
 * ceiling with mood-lit coves, overhead bins, bulkheads with aisle openings, doors, windows that
 * look onto the shared sky/cloud shader, and (A380) the forward staircase.
 */
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Material,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
} from "three";

import { WINDOW_HEIGHT_ABOVE_FLOOR, ceilingY, stationToZ, wallX, windowStations } from "@/lib/aircraft/geometry";
import type { AircraftDetail, Deck } from "@/lib/types";

import { CABIN_LIGHTING, createSkyMaterial, type SkyUniforms } from "./sky";
import { frameState, useExperience } from "./store";

const STAIR_OPENING = 1.9;

function wallGeometry(a: AircraftDetail, deck: Deck, from: number, to: number): BufferGeometry {
  const top = ceilingY(deck) - 0.02;
  const steps = 18;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let side = 0; side < 2; side++) {
    const sgn = side === 0 ? 1 : -1;
    const base = pos.length / 3;
    for (let i = 0; i <= steps; i++) {
      const y = deck.floorY + ((top - deck.floorY) * i) / steps;
      const x = sgn * wallX(a, deck, y);
      pos.push(x, y, stationToZ(a, from), x, y, stationToZ(a, to));
    }
    for (let i = 0; i < steps; i++) {
      const a0 = base + i * 2;
      // inward-facing triangles for both walls
      if (sgn > 0) idx.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2);
      else idx.push(a0, a0 + 2, a0 + 1, a0 + 1, a0 + 2, a0 + 3);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function binShape(a: AircraftDetail, deck: Deck) {
  const top = ceilingY(deck) - 0.02;
  const bottom = ceilingY(deck) - 0.6;
  const outerTop = wallX(a, deck, top);
  const outerBottom = wallX(a, deck, bottom);
  const inner = outerBottom - 0.6;
  const s = new Shape();
  s.moveTo(outerTop + 0.02, top);
  s.lineTo(outerBottom + 0.02, bottom);
  s.lineTo(inner + 0.06, bottom);
  s.quadraticCurveTo(inner - 0.02, bottom + 0.02, inner, bottom + 0.12);
  s.lineTo(inner + 0.1, top);
  s.closePath();
  return { shape: s, inner };
}

function carpetTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#18222f";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(${150 + Math.random() * 60},${150 + Math.random() * 60},${170 + Math.random() * 60},${Math.random() * 0.05})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  ctx.strokeStyle = "rgba(197,164,109,0.22)";
  ctx.lineWidth = 2;
  for (let k = 0; k < 2; k++) {
    ctx.beginPath();
    ctx.moveTo(128, 20 + k * 128);
    ctx.lineTo(176, 64 + k * 128);
    ctx.lineTo(128, 108 + k * 128);
    ctx.lineTo(80, 64 + k * 128);
    ctx.closePath();
    ctx.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function roundedRect(w: number, h: number, r: number, hole?: [number, number, number]) {
  const make = (W: number, H: number, R: number) => {
    const s = new Shape();
    s.moveTo(-W / 2 + R, -H / 2);
    s.lineTo(W / 2 - R, -H / 2);
    s.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + R);
    s.lineTo(W / 2, H / 2 - R);
    s.quadraticCurveTo(W / 2, H / 2, W / 2 - R, H / 2);
    s.lineTo(-W / 2 + R, H / 2);
    s.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - R);
    s.lineTo(-W / 2, -H / 2 + R);
    s.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + R, -H / 2);
    return s;
  };
  const s = make(w, h, r);
  if (hole) s.holes.push(make(...hole));
  return new ShapeGeometry(s, 8);
}

interface DeckBuild {
  deck: Deck;
  walls: BufferGeometry;
  floors: { w: number; from: number; to: number }[];
  ceilings: { w: number; from: number; to: number }[];
  runners: { x: number; from: number; to: number }[];
  bins: { geo: ExtrudeGeometry; side: 1 | -1; z: number }[];
  centerBins: { x: number; w: number; from: number; to: number }[];
  coves: { x: number; from: number; to: number }[];
  bulkheads: { x: number; w: number; z: number; h: number }[];
  doors: { x: number; z: number; side: 1 | -1 }[];
  windows: { x: number; y: number; z: number; side: 1 | -1; tilt: number }[];
  stairs: boolean;
}

function buildDeck(a: AircraftDetail, deck: Deck): DeckBuild {
  const ceil = ceilingY(deck);
  const floorW = 2 * wallX(a, deck, deck.floorY + 0.01);
  const sections = a.sections.filter((s) => s.deck === deck.id).sort((p, q) => p.startStation - q.startStation);
  const start = deck.startStation - 0.1;
  const end = deck.endStation + 0.1;
  const stairs = a.stairsStation != null;
  // A380: the forward stairwell needs openings in the main-deck ceiling and the upper-deck floor.
  const opening = stairs ? [a.stairsStation! - 0.4, a.stairsStation! + STAIR_OPENING] : null;
  const splitAround = (from: number, to: number, w: number) =>
    opening && opening[1] > from && opening[0] < to
      ? [
          { w, from, to: Math.max(from, opening[0]) },
          { w, from: Math.min(to, opening[1]), to },
        ].filter((p) => p.to - p.from > 0.05)
      : [{ w, from, to }];
  const isUpper = deck.floorY > 0.5;
  const { inner } = binShape(a, deck);

  const bins: DeckBuild["bins"] = [];
  const centerBins: DeckBuild["centerBins"] = [];
  const coves: DeckBuild["coves"] = [];
  const runners: DeckBuild["runners"] = [];
  for (const sec of sections) {
    const from = sec.startStation - 0.35;
    const to = sec.endStation + 0.25;
    for (const side of [1, -1] as const) {
      const { shape } = binShape(a, deck);
      const geo = new ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false });
      bins.push({ geo, side, z: stationToZ(a, from) });
      coves.push({ x: side * (inner + 0.06), from, to });
    }
    if (sec.cabin === "economy" && sec.aisles.length === 2) {
      centerBins.push({ x: (sec.aisles[0] + sec.aisles[1]) / 2, w: Math.abs(sec.aisles[1] - sec.aisles[0]) - 0.95, from, to });
    }
    for (const x of sec.aisles) runners.push({ x, from: sec.startStation - 0.6, to: sec.endStation + 0.3 });
  }

  const bulkheads: DeckBuild["bulkheads"] = [];
  const addWall = (station: number, openings: number[]) => {
    const half = wallX(a, deck, deck.floorY + 0.6) + 0.05;
    const edges = [-half, ...openings.flatMap((o) => [o - 0.45, o + 0.45]), half];
    for (let i = 0; i < edges.length; i += 2) {
      const w = edges[i + 1] - edges[i];
      if (w > 0.05) bulkheads.push({ x: (edges[i] + edges[i + 1]) / 2, w, z: stationToZ(a, station), h: ceil - deck.floorY });
    }
  };
  addWall(start, []);
  addWall(end, []);
  for (let i = 0; i < sections.length - 1; i++) {
    if (sections[i].cabin !== sections[i + 1].cabin) {
      addWall((sections[i].endStation + sections[i + 1].startStation) / 2, sections[i + 1].aisles);
    }
  }

  const doors: DeckBuild["doors"] = a.doors
    .filter((d) => d.deck === deck.id)
    .flatMap((d) => ([-1, 1] as const).map((side) => ({ side, z: stationToZ(a, d.station), x: side * (wallX(a, deck, deck.floorY + 1.7) - 0.035) })));

  const windows: DeckBuild["windows"] = [];
  const wy = deck.floorY + WINDOW_HEIGHT_ABOVE_FLOOR;
  const slope = Math.atan2(wallX(a, deck, wy - 0.05) - wallX(a, deck, wy + 0.05), 0.1);
  for (const s of windowStations(a, deck)) {
    for (const side of [-1, 1] as const) windows.push({ side, x: side * (wallX(a, deck, wy) - 0.015), y: wy, z: stationToZ(a, s), tilt: slope });
  }

  return {
    deck,
    walls: wallGeometry(a, deck, start, end),
    floors: isUpper ? splitAround(start, end, floorW) : [{ w: floorW, from: start, to: end }],
    ceilings: !isUpper && stairs ? splitAround(start, end, 2 * inner) : [{ w: 2 * inner, from: start, to: end }],
    runners,
    bins,
    centerBins,
    coves,
    bulkheads,
    doors,
    windows,
    stairs: stairs && !isUpper,
  };
}

function Windows({ items, sky, frames }: { items: DeckBuild["windows"]; sky: Material; frames: Material }) {
  const panes = useRef<InstancedMesh>(null);
  const rings = useRef<InstancedMesh>(null);
  const geos = useMemo(() => ({ pane: roundedRect(0.25, 0.36, 0.11), ring: roundedRect(0.4, 0.52, 0.17, [0.25, 0.36, 0.11]) }), []);
  useEffect(() => {
    const o = new Object3D();
    items.forEach((w, i) => {
      o.position.set(w.x, w.y, w.z);
      o.rotation.set(0, w.side > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
      o.rotateX(w.tilt); // follow the sidewall's curvature (both sides tilt the same way)
      o.updateMatrix();
      panes.current?.setMatrixAt(i, o.matrix);
      o.translateZ(0.004);
      o.updateMatrix();
      rings.current?.setMatrixAt(i, o.matrix);
    });
    for (const m of [panes.current, rings.current]) {
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [items]);
  useEffect(() => () => Object.values(geos).forEach((g) => g.dispose()), [geos]);
  return (
    <>
      <instancedMesh ref={panes} args={[geos.pane, sky, items.length]} />
      <instancedMesh ref={rings} args={[geos.ring, frames, items.length]} />
    </>
  );
}

export function Interior({ aircraft: a, skyUniforms }: { aircraft: AircraftDetail; skyUniforms: SkyUniforms }) {
  const group = useRef<Group>(null);
  const lighting = useExperience((s) => s.lighting);
  const decks = useMemo(() => a.decks.map((d) => buildDeck(a, d)), [a]);

  const mats = useMemo(() => {
    const carpet = carpetTexture();
    if (carpet) carpet.repeat.set(4, 30);
    return {
      wall: new MeshStandardMaterial({ color: "#ebe5d9", roughness: 0.85 }),
      ceiling: new MeshStandardMaterial({ color: "#f3efe6", roughness: 0.9, emissive: new Color("#fff4e2"), emissiveIntensity: 0.12 }),
      floor: new MeshStandardMaterial({ color: "#ffffff", map: carpet ?? undefined, roughness: 0.95 }),
      runner: new MeshStandardMaterial({ color: "#26354a", roughness: 0.95 }),
      bin: new MeshStandardMaterial({ color: "#f6f2ea", roughness: 0.55 }),
      binLip: new MeshStandardMaterial({ color: "#c5a46d", roughness: 0.35, metalness: 0.7 }),
      bulkhead: new MeshStandardMaterial({ color: "#e6dfd1", roughness: 0.7 }),
      door: new MeshStandardMaterial({ color: "#d9d2c4", roughness: 0.6 }),
      frame: new MeshStandardMaterial({ color: "#f2ede4", roughness: 0.6 }),
      cove: new MeshBasicMaterial({ color: new Color(CABIN_LIGHTING.cruise.cove), toneMapped: false }),
      stairs: new MeshStandardMaterial({ color: "#1f2b39", roughness: 0.9 }),
      sky: createSkyMaterial(skyUniforms, { exposure: 1.1, tint: 0.2 }),
    };
  }, [skyUniforms]);

  useEffect(
    () => () => {
      for (const m of Object.values(mats)) {
        (m as MeshStandardMaterial).map?.dispose();
        m.dispose();
      }
      decks.forEach((d) => {
        d.walls.dispose();
        d.bins.forEach((b) => b.geo.dispose());
      });
    },
    [mats, decks],
  );

  const coveTarget = useMemo(() => new Color(), []);
  useFrame((_, dt) => {
    if (group.current) group.current.visible = frameState.hullDistance < 5;
    const preset = CABIN_LIGHTING[lighting];
    coveTarget.set(preset.cove).multiplyScalar(preset.coveStrength);
    mats.cove.color.lerp(coveTarget, 1 - Math.exp(-dt * 3));
    const ceilTarget = lighting === "night" ? 0.02 : lighting === "boarding" ? 0.22 : 0.1;
    mats.ceiling.emissiveIntensity += (ceilTarget - mats.ceiling.emissiveIntensity) * (1 - Math.exp(-dt * 3));
  });

  return (
    <group ref={group} name="interior">
      {decks.map((d) => {
        const ceil = ceilingY(d.deck);
        return (
          <group key={d.deck.id}>
            <mesh geometry={d.walls} material={mats.wall} />
            {d.floors.map((f, i) => (
              <mesh key={`f${i}`} material={mats.floor} rotation={[-Math.PI / 2, 0, 0]} position={[0, d.deck.floorY, stationToZ(a, (f.from + f.to) / 2)]}>
                <planeGeometry args={[f.w, f.to - f.from]} />
              </mesh>
            ))}
            {d.runners.map((r, i) => (
              <mesh key={`r${i}`} material={mats.runner} rotation={[-Math.PI / 2, 0, 0]} position={[r.x, d.deck.floorY + 0.004, stationToZ(a, (r.from + r.to) / 2)]}>
                <planeGeometry args={[0.52, r.to - r.from]} />
              </mesh>
            ))}
            {d.ceilings.map((c, i) => (
              <mesh key={`c${i}`} material={mats.ceiling} rotation={[Math.PI / 2, 0, 0]} position={[0, ceil, stationToZ(a, (c.from + c.to) / 2)]}>
                <planeGeometry args={[c.w, c.to - c.from]} />
              </mesh>
            ))}
            {d.bins.map((b, i) => (
              <mesh key={`b${i}`} geometry={b.geo} material={mats.bin} position={[0, 0, b.z]} scale={[b.side, 1, 1]} />
            ))}
            {d.coves.map((c, i) => (
              <mesh key={`v${i}`} material={mats.cove} position={[c.x, ceil - 0.05, stationToZ(a, (c.from + c.to) / 2)]}>
                <boxGeometry args={[0.05, 0.02, c.to - c.from]} />
              </mesh>
            ))}
            {d.centerBins.map((c, i) => (
              <group key={`cb${i}`} position={[c.x, ceil - 0.3, stationToZ(a, (c.from + c.to) / 2)]}>
                <mesh material={mats.bin}>
                  <boxGeometry args={[c.w, 0.52, c.to - c.from]} />
                </mesh>
                <mesh material={mats.cove} position={[0, 0.27, 0]}>
                  <boxGeometry args={[c.w + 0.1, 0.02, c.to - c.from]} />
                </mesh>
              </group>
            ))}
            {d.bulkheads.map((b, i) => (
              <group key={`k${i}`} position={[b.x, d.deck.floorY + b.h / 2, b.z]}>
                <mesh material={mats.bulkhead}>
                  <boxGeometry args={[b.w, b.h, 0.08]} />
                </mesh>
                <mesh material={mats.binLip} position={[0, b.h * 0.12, 0]}>
                  <boxGeometry args={[b.w, 0.025, 0.1]} />
                </mesh>
              </group>
            ))}
            {d.doors.map((door, i) => (
              <group key={`d${i}`} position={[door.x, d.deck.floorY + 0.98, door.z]}>
                <mesh material={mats.door}>
                  <boxGeometry args={[0.06, 1.9, 1.05]} />
                </mesh>
                <mesh material={mats.binLip} position={[-door.side * 0.04, 0.05, 0.3]}>
                  <boxGeometry args={[0.03, 0.3, 0.05]} />
                </mesh>
              </group>
            ))}
            <Windows items={d.windows} sky={mats.sky} frames={mats.frame} />
            {d.stairs && a.stairsStation != null ? <Staircase a={a} material={mats.stairs} /> : null}
          </group>
        );
      })}
    </group>
  );
}

function Staircase({ a, material }: { a: AircraftDetail; material: Material }) {
  const upper = a.decks.find((d) => d.floorY > 0.5);
  const geo = useMemo(() => new BoxGeometry(1.15, 1, 1), []);
  if (!upper) return null;
  const steps = 13;
  const run = 1.6;
  const start = stationToZ(a, a.stairsStation!);
  return (
    <group>
      {Array.from({ length: steps }, (_, i) => {
        const h = (upper.floorY * (i + 1)) / steps;
        return <mesh key={i} geometry={geo} material={material} position={[0, h / 2, start + (run * (i + 0.5)) / steps]} scale={[1, h, run / steps]} />;
      })}
    </group>
  );
}
