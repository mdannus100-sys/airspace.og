"use client";

/**
 * Procedural aircraft exterior generated from the API's dimensions. Representative, not a
 * photoreal model: an elliptical-section fuselage with nose/tail taper, swept lifting surfaces,
 * nacelles with spinning fans, windows and the airspace.og livery.
 */
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LatheGeometry,
  Material,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  ShapeGeometry,
  Shape,
  SRGBColorSpace,
  Vector2,
} from "three";

import {
  WINDOW_HEIGHT_ABOVE_FLOOR,
  noseLength,
  profileAt,
  skinPoint,
  skinThetaAtHeight,
  stationToZ,
  tailStart,
  windowStations,
  wingOf,
} from "@/lib/aircraft/geometry";
import type { AircraftDetail } from "@/lib/types";

import { frameState } from "./store";

const IVORY = new Color("#f4f1ea");
const NAVY = new Color("#172330");
const GOLD = new Color("#c5a46d");

function buildFuselage(a: AircraftDetail): BufferGeometry {
  const L = a.length;
  const nose = noseLength(a);
  const tail = tailStart(a);
  const stations: number[] = [];
  for (let i = 0; i <= 30; i++) stations.push(Math.max(0.002, nose * Math.pow(i / 30, 1.7)));
  for (let s = nose + 1.5; s < tail; s += 1.5) stations.push(s);
  for (let i = 0; i <= 30; i++) stations.push(tail + (L - 0.05 - tail) * (i / 30));
  const radial = 64;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new Color();
  stations.forEach((s, i) => {
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * Math.PI * 2;
      const p = skinPoint(a, s, th);
      pos.push(p.x, p.y, p.z);
      const v = Math.sin(th);
      if (v < -0.42) c.copy(NAVY);
      else if (v < -0.33) c.copy(GOLD);
      else c.copy(IVORY);
      if (s > tail + (L - tail) * 0.55 && v > -0.2) c.lerp(NAVY, Math.min(1, (s - tail - (L - tail) * 0.55) / 4));
      col.push(c.r, c.g, c.b);
      if (i < stations.length - 1 && j < radial) {
        const a0 = i * (radial + 1) + j;
        const b0 = a0 + 1;
        const c0 = a0 + radial + 1;
        const d0 = c0 + 1;
        idx.push(a0, b0, c0, b0, d0, c0);
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface SurfaceSpec {
  rootStation: number;
  rootChord: number;
  tipChord: number;
  span: number;
  sweep: number;
  thickness: number;
  length: number;
  /** upper/lower thickness split: wings are cambered, fins and tailplanes symmetric */
  camber?: [number, number];
}

/** Lifting surface in local space: span along +X, chord along +Z (stations), thickness along Y. */
function buildSurface(spec: SurfaceSpec): BufferGeometry {
  const N = 14;
  const M = 18;
  const pos: number[] = [];
  const idx: number[] = [];
  const naca = (c: number) => 0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4;
  for (const surf of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const f = i / N;
      const x = spec.span * f;
      const le = spec.rootStation + Math.tan(spec.sweep) * x;
      const chord = spec.rootChord + (spec.tipChord - spec.rootChord) * f;
      const t = spec.thickness * chord * (1 - 0.35 * f);
      for (let j = 0; j <= M; j++) {
        const cc = (1 - Math.cos((j / M) * Math.PI)) / 2;
        const yt = 5 * t * naca(cc);
        const [up, low] = spec.camber ?? [0.95, 0.55];
        pos.push(x, surf > 0 ? yt * up : -yt * low, le + cc * chord - spec.length / 2);
      }
    }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < M; j++) {
        const a0 = base + i * (M + 1) + j;
        const b0 = a0 + 1;
        const c0 = a0 + M + 1;
        const d0 = c0 + 1;
        if (surf > 0) idx.push(a0, b0, c0, b0, d0, c0);
        else idx.push(a0, c0, b0, b0, c0, d0);
      }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildNacelle(r: number, len: number): BufferGeometry {
  const pts = [
    new Vector2(r * 0.86, 0),
    new Vector2(r * 0.97, len * 0.05),
    new Vector2(r * 1.0, len * 0.2),
    new Vector2(r * 0.96, len * 0.55),
    new Vector2(r * 0.78, len * 0.86),
    new Vector2(r * 0.6, len * 1.0),
    new Vector2(r * 0.42, len * 1.04),
    new Vector2(r * 0.2, len * 1.16),
    new Vector2(0.01, len * 1.2),
  ];
  return new LatheGeometry(pts, 48);
}

function logoTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = "#c5a46d";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(256, 256, 190, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#c5a46d";
  ctx.font = "italic 600 220px Georgia, 'Times New Roman', serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("ao", 256, 270);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function roundedRect(w: number, h: number, r: number) {
  const s = new Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return new ShapeGeometry(s, 6);
}

export function Exterior({ aircraft: a }: { aircraft: AircraftDetail }) {
  const group = useRef<Group>(null);
  const fans = useRef<Group[]>([]);

  const parts = useMemo(() => {
    const wing = wingOf(a);
    const halfW = a.fuselageWidth / 2;
    const rootX = halfW * 0.55;
    const wingGeo = buildSurface({
      rootStation: wing.rootStation + Math.tan(wing.sweep) * -(halfW - rootX),
      rootChord: wing.rootChord * 1.08,
      tipChord: wing.tipChord,
      span: wing.halfSpan - rootX,
      sweep: wing.sweep,
      thickness: 0.115,
      length: 0,
    });
    const tail = tailStart(a);
    const hsStation = a.length - a.length * 0.155;
    const hsProfile = profileAt(a, hsStation + 2);
    const hsGeo = buildSurface({
      rootStation: hsStation,
      rootChord: a.length * 0.105,
      tipChord: a.length * 0.04,
      span: a.wingspan * 0.17,
      sweep: (36 * Math.PI) / 180,
      thickness: 0.1,
      length: 0,
      camber: [0.75, 0.75],
    });
    const finStation = a.length - a.length * 0.21;
    const finProfile = profileAt(a, finStation + 3);
    const finHeight = Math.max(a.height - a.fuselageHeight - 2.5, a.fuselageHeight * 1.2);
    const finGeo = buildSurface({
      rootStation: finStation,
      rootChord: a.length * 0.16,
      tipChord: a.length * 0.055,
      span: finHeight,
      sweep: (40 * Math.PI) / 180,
      thickness: 0.11,
      length: 0,
      camber: [0.75, 0.75],
    });
    const engineFracs = a.engines === 4 ? [0.27, 0.54] : [0.33];
    const engineR = a.fuselageWidth * (a.engines === 4 ? 0.22 : 0.27);
    const engineLen = engineR * 4.2;
    const engines = engineFracs.flatMap((f) =>
      ([-1, 1] as const).map((side) => {
        const x = halfW + f * (wing.halfSpan - halfW);
        const le = wing.rootStation + Math.tan(wing.sweep) * (x - halfW);
        const wy = wing.y + Math.tan(wing.dihedral) * (x - halfW);
        return { side, x: side * x, y: wy - engineR - 0.45, frontZ: stationToZ(a, le - engineLen * 0.62), wingY: wy };
      }),
    );
    return {
      fuselage: buildFuselage(a),
      wingGeo,
      wing,
      rootX,
      hsGeo,
      hsY: a.floorOffset + hsProfile.dy + 0.2 * (a.fuselageHeight / 2) * hsProfile.scale,
      finGeo,
      finY: a.floorOffset + finProfile.dy + (a.fuselageHeight / 2) * finProfile.scale * 0.82,
      finStation,
      finHeight,
      nacelle: buildNacelle(engineR, engineLen),
      engineR,
      engineLen,
      engines,
      tail,
    };
  }, [a]);

  const materials = useMemo(() => {
    const skin = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.18, clearcoat: 0.85, clearcoatRoughness: 0.2 });
    const wingMat = new MeshStandardMaterial({ color: "#d7dade", roughness: 0.42, metalness: 0.35, side: DoubleSide });
    const fin = new MeshPhysicalMaterial({ color: NAVY, roughness: 0.32, metalness: 0.25, clearcoat: 0.8, side: DoubleSide });
    const nacelle = new MeshPhysicalMaterial({ color: "#eceae4", roughness: 0.28, metalness: 0.4, clearcoat: 0.6 });
    const dark = new MeshStandardMaterial({ color: "#0b1016", roughness: 0.25, metalness: 0.6 });
    const glass = new MeshStandardMaterial({ color: "#0d1622", roughness: 0.08, metalness: 0.9 });
    const spinner = new MeshStandardMaterial({ color: "#c9ccd1", roughness: 0.2, metalness: 0.85 });
    const tex = logoTexture();
    const logo = new MeshStandardMaterial({ map: tex ?? undefined, transparent: true, roughness: 0.3, metalness: 0.6, side: DoubleSide, depthWrite: false });
    return { skin, wingMat, fin, nacelle, dark, glass, spinner, logo };
  }, []);

  useEffect(
    () => () => {
      Object.values(parts).forEach((p) => p instanceof BufferGeometry && p.dispose());
      Object.values(materials).forEach((m) => {
        (m as MeshStandardMaterial).map?.dispose();
        (m as Material).dispose();
      });
    },
    [parts, materials],
  );

  const windows = useMemo(() => {
    const geo = roundedRect(a.code === "B789" ? 0.28 : 0.24, a.code === "B789" ? 0.42 : 0.34, 0.1);
    const items: { x: number; y: number; z: number; ry: number; rz: number }[] = [];
    for (const deck of a.decks) {
      const y = deck.floorY + WINDOW_HEIGHT_ABOVE_FLOOR;
      for (const s of windowStations(a, deck)) {
        for (const side of [-1, 1] as const) {
          const th = skinThetaAtHeight(a, s, y, side);
          const p = skinPoint(a, s, th);
          items.push({ x: p.x + p.nx * 0.012, y: p.y + p.ny * 0.012, z: p.z, ry: Math.atan2(p.nx, 0), rz: Math.atan2(p.ny, Math.abs(p.nx)) * side });
        }
      }
    }
    // cockpit windows
    const ck = noseLength(a) * 0.42;
    for (const side of [-1, 1] as const)
      for (let k = 0; k < 3; k++) {
        const s = ck + k * 0.55;
        const th = skinThetaAtHeight(a, s, a.floorOffset + a.fuselageHeight * 0.17 - k * 0.04, side);
        const p = skinPoint(a, s, th);
        items.push({ x: p.x + p.nx * 0.02, y: p.y + p.ny * 0.02, z: p.z, ry: Math.atan2(p.nx, 0) + side * 0.3, rz: 0.35 * side });
      }
    return { geo, items };
  }, [a]);

  const windowMesh = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = windowMesh.current;
    if (!mesh) return;
    const o = new Object3D();
    windows.items.forEach((w, i) => {
      o.position.set(w.x, w.y, w.z);
      o.rotation.set(0, w.ry, 0);
      o.rotateX(-w.rz);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [windows]);

  useFrame((_, dt) => {
    // Fade the skin as the camera approaches the window line so we glide inside without clipping.
    const d = frameState.hullDistance;
    const opacity = Math.min(1, Math.max(0, (d - 0.35) / 3.2));
    const visible = d > 0.05;
    if (group.current) group.current.visible = visible;
    for (const m of [materials.skin, materials.wingMat, materials.fin, materials.nacelle] as MeshStandardMaterial[]) {
      const fading = opacity < 0.999;
      if (m.transparent !== fading) {
        m.transparent = fading;
        m.needsUpdate = true;
      }
      m.opacity = opacity;
      m.depthWrite = !fading;
    }
    for (const f of fans.current) if (f) f.rotation.z += dt * 9;
  });

  const { wing, rootX, engines, engineR, engineLen } = parts;
  const finChordMid = stationToZ(a, parts.finStation + a.length * 0.054 + Math.tan((40 * Math.PI) / 180) * parts.finHeight * 0.5);

  return (
    <group ref={group} name="exterior">
      <mesh geometry={parts.fuselage} material={materials.skin} />
      {([-1, 1] as const).map((side) => (
        <group key={side} position={[side * rootX, wing.y, 0]} rotation={[0, 0, side * wing.dihedral]} scale={[side, 1, 1]}>
          <mesh geometry={parts.wingGeo} material={materials.wingMat} position={[0, 0, -a.length / 2]} />
        </group>
      ))}
      {([-1, 1] as const).map((side) => (
        <group key={`hs${side}`} position={[side * 0.4, parts.hsY, 0]} rotation={[0, 0, side * 0.12]} scale={[side, 1, 1]}>
          <mesh geometry={parts.hsGeo} material={materials.wingMat} position={[0, 0, -a.length / 2]} />
        </group>
      ))}
      <group position={[0, parts.finY, 0]} rotation={[0, 0, Math.PI / 2]}>
        <mesh geometry={parts.finGeo} material={materials.fin} position={[0, 0, -a.length / 2]} />
      </group>
      {([-1, 1] as const).map((side) => (
        <mesh key={`logo${side}`} material={materials.logo} position={[side * 0.3, parts.finY + parts.finHeight * 0.45, finChordMid]} rotation={[0, side * Math.PI / 2, 0]}>
          <planeGeometry args={[parts.finHeight * 0.42, parts.finHeight * 0.42]} />
        </mesh>
      ))}
      {engines.map((e, i) => (
        <group key={i} position={[e.x, e.y, e.frontZ]}>
          <mesh geometry={parts.nacelle} material={materials.nacelle} rotation={[Math.PI / 2, 0, 0]} />
          <mesh material={materials.dark} position={[0, 0, 0.35]} rotation={[0, Math.PI, 0]}>
            <circleGeometry args={[engineR * 0.86, 40]} />
          </mesh>
          <group ref={(g) => { if (g) fans.current[i] = g; }} position={[0, 0, 0.38]}>
            <mesh material={materials.spinner} rotation={[-Math.PI / 2, 0, 0]}>
              <coneGeometry args={[engineR * 0.24, engineR * 0.5, 24]} />
            </mesh>
            {Array.from({ length: 18 }, (_, k) => (
              <mesh key={k} material={materials.spinner} rotation={[0, 0, (k / 18) * Math.PI * 2]} position={[0, 0, 0.02]}>
                <boxGeometry args={[engineR * 0.12, engineR * 1.55, 0.02]} />
              </mesh>
            ))}
          </group>
          <mesh material={materials.wingMat} position={[0, engineR + (e.wingY - e.y - engineR) / 2, engineLen * 0.55]}>
            <boxGeometry args={[0.35, Math.max(0.4, e.wingY - e.y - engineR + 0.4), engineLen * 0.75]} />
          </mesh>
        </group>
      ))}
      <instancedMesh ref={windowMesh} args={[windows.geo, materials.glass, windows.items.length]} frustumCulled={false} />
    </group>
  );
}

