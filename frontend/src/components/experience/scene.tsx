"use client";

import { Environment, Lightformer, PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackSide, Color, DirectionalLight, Group, HemisphereLight, Mesh, Vector3 } from "three";

import { sectionsOf, stationToZ } from "@/lib/aircraft/geometry";
import { NavModel } from "@/lib/camera/planner";
import type { AircraftDetail, Cabin } from "@/lib/types";

import { CameraRig } from "./camera-rig";
import { Exterior } from "./exterior";
import { Interior } from "./interior";
import { Seats, type SeatView } from "./seats";
import { CABIN_LIGHTING, applyDaylight, createSkyMaterial, createSkyUniforms, type SkyUniforms } from "./sky";
import { frameState, hotspotElements, useExperience } from "./store";

export interface SceneProps {
  aircraft: AircraftDetail;
  seats?: SeatView[];
  selectableCabin?: Cabin | null;
  selected?: Set<string>;
  onSeatClick?: (code: string) => void;
  onCabinClick?: (cabin: Cabin) => void;
  showcase?: boolean;
  onLowPerformance?: () => void;
}

function SkyDome({ uniforms }: { uniforms: SkyUniforms }) {
  const mesh = useRef<Mesh>(null);
  const material = useMemo(() => createSkyMaterial(uniforms, { side: BackSide }), [uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ camera }) => mesh.current?.position.copy(camera.position));
  return (
    <mesh ref={mesh} material={material} renderOrder={-1} frustumCulled={false}>
      <sphereGeometry args={[1500, 48, 24]} />
    </mesh>
  );
}

/** Advances clouds and blends daylight; drives cabin and sun lighting from the same state. */
function Atmosphere({ uniforms }: { uniforms: SkyUniforms }) {
  const sun = useRef<DirectionalLight>(null);
  const hemi = useRef<HemisphereLight>(null);
  const cabin = useRef<HemisphereLight>(null);
  const daylight = useRef(useExperience.getState().daylight);
  const cycle = useRef(useExperience.getState().daylight);
  const tmp = useMemo(() => new Color(), []);
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const st = useExperience.getState();
    const speed = st.reducedMotion ? 0.15 : 1;
    uniforms.uTime.value += dt * speed;
    let target: number;
    if (st.timelapse && !st.reducedMotion) {
      // Time-lapse: a gentle day → dusk → night → day cycle (~3 minutes), kept out of React state.
      cycle.current = (cycle.current + dt / 90) % 2;
      target = cycle.current > 1 ? 2 - cycle.current : cycle.current;
    } else {
      cycle.current = st.daylight;
      target = st.daylight;
    }
    daylight.current += (target - daylight.current) * (1 - Math.exp(-dt * 2));
    applyDaylight(uniforms, daylight.current);

    const inside = Math.min(1, Math.max(0, 1 - frameState.hullDistance / 3));
    const preset = CABIN_LIGHTING[st.lighting];
    if (sun.current) {
      sun.current.position.copy(uniforms.uSunDir.value).multiplyScalar(200);
      sun.current.color.copy(uniforms.uSunColor.value);
      sun.current.intensity = (2.4 - 1.9 * inside) * (1 - uniforms.uNight.value * 0.8);
    }
    if (hemi.current) {
      hemi.current.color.copy(uniforms.uZenith.value).lerp(tmp.set("#ffffff"), 0.5);
      hemi.current.groundColor.copy(uniforms.uCloudShade.value);
      hemi.current.intensity = (1 - inside) * (0.9 - uniforms.uNight.value * 0.5);
    }
    if (cabin.current) {
      cabin.current.color.lerp(tmp.set(preset.ambient), 1 - Math.exp(-dt * 3));
      cabin.current.intensity += (inside * preset.intensity * 1.6 - cabin.current.intensity) * (1 - Math.exp(-dt * 3));
    }
  });
  return (
    <>
      <directionalLight ref={sun} intensity={2.2} />
      <hemisphereLight ref={hemi} intensity={0.8} />
      <hemisphereLight ref={cabin} intensity={0} groundColor="#b8ab96" />
      <ambientLight intensity={0.12} />
    </>
  );
}

function InsideOnly({ children }: { children: React.ReactNode }) {
  const group = useRef<Group>(null);
  useFrame(() => {
    if (group.current) group.current.visible = frameState.hullDistance < 5;
  });
  return <group ref={group}>{children}</group>;
}

/**
 * Projects each cabin's anchor point to screen space every frame and moves the matching HUD button
 * (plain DOM, rendered by AircraftExperience) — no nested React roots, CSP-safe CSSOM transforms.
 */
function HotspotProjector({ aircraft: a }: { aircraft: AircraftDetail }) {
  const { camera, size } = useThree();
  const anchors = useMemo(
    () =>
      a.cabins.map((cabin) => {
        const secs = sectionsOf(a, cabin);
        const from = Math.min(...secs.map((s) => s.startStation));
        const to = Math.max(...secs.map((s) => s.endStation));
        const deck = a.decks.find((d) => d.id === secs[0].deck)!;
        return { cabin, y: deck.floorY + 2.4 + (a.decks.length > 1 && deck.floorY < 0.5 ? -0.4 : 0), z: stationToZ(a, (from + to) / 2) };
      }),
    [a],
  );
  const v = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const side = camera.position.x > 0 ? 1 : -1;
    for (const h of anchors) {
      const el = hotspotElements.get(h.cabin);
      if (!el) continue;
      v.set(side * (a.fuselageWidth / 2 + 0.4), h.y, h.z).project(camera);
      const onScreen = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px) translate(-50%, -50%)`;
      el.style.visibility = onScreen ? "" : "hidden";
    }
  });
  return null;
}
export default function Scene({ aircraft, seats, selectableCabin = null, selected, onSeatClick, onCabinClick, showcase = false, onLowPerformance }: SceneProps) {
  const nav = useMemo(() => new NavModel(aircraft), [aircraft]);
  const uniforms = useMemo(() => createSkyUniforms(), []);
  const [dpr, setDpr] = useState(1.5);
  const selectedSet = useMemo(() => selected ?? new Set<string>(), [selected]);

  return (
    <Canvas
      dpr={[1, dpr]}
      gl={{ antialias: true, powerPreference: "high-performance", alpha: false }}
      camera={{ fov: 38, near: 0.05, far: 3000 }}
      aria-hidden={showcase || undefined}
      className="touch-none"
    >
      <PerformanceMonitor
        onDecline={() => setDpr(1)}
        onIncline={() => setDpr(showcase ? 1.5 : 1.75)}
        flipflops={3}
        onFallback={() => {
          setDpr(1);
          onLowPerformance?.();
        }}
      />
      <SkyDome uniforms={uniforms} />
      <Atmosphere uniforms={uniforms} />
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 12, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[40, 40, 1]} color="#f4f1ea" />
        <Lightformer form="rect" intensity={1.4} position={[-20, 4, -10]} rotation={[0, Math.PI / 2, 0]} scale={[30, 8, 1]} color="#ffd7a0" />
        <Lightformer form="rect" intensity={0.8} position={[20, 2, 10]} rotation={[0, -Math.PI / 2, 0]} scale={[30, 6, 1]} color="#8fb0ff" />
      </Environment>
      <Exterior aircraft={aircraft} />
      {!showcase && (
        <>
          <Interior aircraft={aircraft} skyUniforms={uniforms} />
          {seats && onSeatClick ? (
            <InsideOnly>
              <Seats aircraft={aircraft} seats={seats} selectableCabin={selectableCabin} selected={selectedSet} onSeatClick={onSeatClick} />
            </InsideOnly>
          ) : null}
          {onCabinClick ? <HotspotProjector aircraft={aircraft} /> : null}
        </>
      )}
      <CameraRig nav={nav} showcase={showcase} />
    </Canvas>
  );
}
