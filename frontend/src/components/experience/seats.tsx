"use client";

import { useFrame, type ThreeEvent } from "@react-three/fiber";
import gsap from "gsap";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Color, InstancedMesh, Material, Matrix4, MeshStandardMaterial, Vector3 } from "three";

import { deckById, nearestAisle, stationToZ } from "@/lib/aircraft/geometry";
import type { AircraftDetail, Cabin, SeatLayout } from "@/lib/types";

import { productParts, type MaterialKey, type PartName, type PoseValues, type ProductParts } from "./seat-parts";
import { useExperience } from "./store";

export interface SeatView extends SeatLayout {
  status?: "available" | "occupied";
  feeMinor?: number;
}

interface SeatGroupData {
  key: string;
  product: string;
  seats: SeatView[];
  origins: Vector3[];
  hasTray: boolean[];
  parts: ProductParts;
}

const FABRIC: Record<Cabin, string> = { economy: "#34495f", business: "#2b3c52", first: "#e8dcc4" };
const OCCUPIED: Record<Cabin, string> = { economy: "#5a6069", business: "#585e67", first: "#8f897e" };
const SELECTED = new Color("#c5a46d");
const HOVER = new Color("#e3cd9c");
const FOCUS = new Color("#f2dba8");
const DIM = new Color("#151b23");

const REST: PoseValues = { recline: 0, bed: 0, tray: 0, door: 0 };

function buildGroups(a: AircraftDetail, seats: SeatView[]): SeatGroupData[] {
  const byKey = new Map<string, SeatView[]>();
  for (const s of seats) {
    const sec = a.sections[s.section];
    const aisle = nearestAisle(sec, s.x);
    const side = aisle >= s.x ? 1 : -1;
    const key = `${s.section}:${side}`;
    const list = byKey.get(key) ?? [];
    list.push(s);
    byKey.set(key, list);
  }
  const codes = new Set(seats.map((s) => `${s.section}:${s.row}${s.letter}`));
  return [...byKey.entries()].map(([key, list]) => {
    const [secIndex, sideStr] = key.split(":");
    const sec = a.sections[Number(secIndex)];
    const product = a.products[sec.product];
    const side = (Number(sideStr) as -1 | 1) ?? 1;
    const deck = deckById(a, sec.deck);
    const rowsInSection = [...new Set(a.sections.filter((x) => x.index === sec.index).flatMap(() => list.map((s) => s.row)))].sort((p, q) => p - q);
    return {
      key,
      product: sec.product,
      seats: list,
      origins: list.map((s) => new Vector3(s.x, deck.floorY, stationToZ(a, s.station))),
      hasTray: list.map((s) => {
        const idx = rowsInSection.indexOf(s.row);
        return idx > 0 && codes.has(`${s.section}:${rowsInSection[idx - 1]}${s.letter}`);
      }),
      parts: productParts(sec.product, sec.seatWidth, product?.seatLength ?? 0.72, sec.pitch, side),
    };
  });
}

interface SeatsProps {
  aircraft: AircraftDetail;
  seats: SeatView[];
  selectableCabin: Cabin | null;
  selected: Set<string>;
  onSeatClick: (code: string) => void;
}

export function Seats({ aircraft, seats, selectableCabin, selected, onSeatClick }: SeatsProps) {
  // Geometry depends only on the layout, not on availability, so status updates never rebuild meshes.
  const layoutKey = `${aircraft.code}:${seats.length}`;
  const groups = useMemo(() => buildGroups(aircraft, seats), [layoutKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const status = useMemo(() => new Map(seats.map((s) => [s.code, s.status ?? "available"])), [seats]);
  const pose = useRef<PoseValues>({ ...REST });
  const seatPose = useExperience((s) => s.seatPose);
  const focused = useExperience((s) => s.focusedSeat);
  const reduced = useExperience((s) => s.reducedMotion);

  const mats = useMemo<Record<MaterialKey | "shellFirst" | "shellBiz", Material>>(
    () => ({
      fabric: new MeshStandardMaterial({ color: "#ffffff", roughness: 0.82 }),
      shell: new MeshStandardMaterial({ color: "#22303f", roughness: 0.5, metalness: 0.1 }),
      shellBiz: new MeshStandardMaterial({ color: "#22303f", roughness: 0.5, metalness: 0.1 }),
      shellFirst: new MeshStandardMaterial({ color: "#efe7d8", roughness: 0.42, metalness: 0.05 }),
      trim: new MeshStandardMaterial({ color: "#c5a46d", roughness: 0.28, metalness: 0.85 }),
      screen: new MeshStandardMaterial({ color: "#0b1320", emissive: new Color("#1d3a66"), emissiveIntensity: 0.9, roughness: 0.15 }),
      tray: new MeshStandardMaterial({ color: "#3a3f47", roughness: 0.6 }),
      frame: new MeshStandardMaterial({ color: "#2a2f36", roughness: 0.5, metalness: 0.4 }),
    }),
    [],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  useEffect(() => () => groups.forEach((g) => g.parts.parts.forEach((p) => p.geometry.dispose())), [groups]);

  useEffect(() => {
    // Snap back to rest whenever the focused seat changes, then animate requested poses.
    gsap.killTweensOf(pose.current);
    Object.assign(pose.current, REST);
  }, [focused]);

  useEffect(() => {
    gsap.to(pose.current, {
      recline: seatPose.recline ? 1 : 0,
      bed: seatPose.bed ? 1 : 0,
      tray: seatPose.tray ? 1 : 0,
      door: seatPose.door ? 1 : 0,
      duration: reduced ? 0 : 1.4,
      ease: "power2.inOut",
      overwrite: true,
    });
  }, [seatPose, reduced]);

  return (
    <group name="seats">
      {groups.map((g) => (
        <SeatGroup key={g.key} group={g} mats={mats} status={status} selectableCabin={selectableCabin} selected={selected} pose={pose} onSeatClick={onSeatClick} />
      ))}
    </group>
  );
}

interface GroupProps {
  group: SeatGroupData;
  mats: Record<string, Material>;
  status: Map<string, string>;
  selectableCabin: Cabin | null;
  selected: Set<string>;
  pose: React.RefObject<PoseValues>;
  onSeatClick: (code: string) => void;
}

const m4 = new Matrix4();
const zero = new Matrix4().makeScale(0, 0, 0);

function SeatGroup({ group, mats, status, selectableCabin, selected, pose, onSeatClick }: GroupProps) {
  const meshes = useRef<Partial<Record<PartName, InstancedMesh | null>>>({});
  const focused = useExperience((s) => s.focusedSeat);
  const hovered = useExperience((s) => s.hoveredSeat);
  const setStore = useExperience((s) => s.set);
  const lastPosed = useRef<number>(-1);
  const focusIndex = useMemo(() => group.seats.findIndex((s) => s.code === focused), [group.seats, focused]);

  const writeSeat = (i: number, v: PoseValues) => {
    const o = group.origins[i];
    for (const part of group.parts.parts) {
      const mesh = meshes.current[part.name];
      if (!mesh) continue;
      if (part.name === "tray" && !group.hasTray[i]) {
        mesh.setMatrixAt(i, zero);
      } else {
        const t = group.parts.pose(part.name, v);
        m4.makeRotationX(t.rx).setPosition(o.x + part.pivot[0], o.y + part.pivot[1], o.z + part.pivot[2] + t.dz);
        mesh.setMatrixAt(i, m4);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  useLayoutEffect(() => {
    for (let i = 0; i < group.seats.length; i++) writeSeat(i, REST);
    Object.values(meshes.current).forEach((m) => m?.computeBoundingSphere());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group]);

  useEffect(() => {
    const c = new Color();
    group.seats.forEach((s, i) => {
      const occupied = status.get(s.code) === "occupied";
      const otherCabin = selectableCabin != null && s.cabin !== selectableCabin;
      if (selected.has(s.code)) c.copy(SELECTED);
      else if (s.code === focused) c.copy(FOCUS);
      else if (s.code === hovered && !occupied && !otherCabin) c.copy(HOVER);
      else c.set(occupied ? OCCUPIED[s.cabin] : FABRIC[s.cabin]);
      if (otherCabin && !selected.has(s.code)) c.lerp(DIM, 0.45);
      for (const part of group.parts.parts) if (part.colorize) meshes.current[part.name]?.setColorAt(i, c);
    });
    for (const part of group.parts.parts) {
      const m = meshes.current[part.name];
      if (part.colorize && m?.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }, [group, status, selectableCabin, selected, focused, hovered]);

  useFrame(() => {
    if (lastPosed.current !== -1 && lastPosed.current !== focusIndex) {
      writeSeat(lastPosed.current, REST);
      lastPosed.current = -1;
    }
    if (focusIndex >= 0 && pose.current) {
      writeSeat(focusIndex, pose.current);
      lastPosed.current = focusIndex;
    }
  });

  const handlers = {
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      const seat = e.instanceId != null ? group.seats[e.instanceId] : undefined;
      if (seat && useExperience.getState().hoveredSeat !== seat.code) {
        setStore({ hoveredSeat: seat.code });
        document.body.style.cursor = "pointer";
      }
    },
    onPointerOut: () => {
      setStore({ hoveredSeat: null });
      document.body.style.cursor = "";
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 6) return; // that was a look-around drag, not a click
      e.stopPropagation();
      const seat = e.instanceId != null ? group.seats[e.instanceId] : undefined;
      if (seat) onSeatClick(seat.code);
    },
  };

  const materialFor = (key: MaterialKey) => {
    if (key === "shell") return group.product === "first-suite" ? mats.shellFirst : mats.shellBiz;
    return mats[key];
  };

  return (
    <>
      {group.parts.parts.map((part) => (
        <instancedMesh
          key={part.name}
          ref={(m) => {
            meshes.current[part.name] = m;
          }}
          args={[part.geometry, materialFor(part.material), group.seats.length]}
          {...(part.pickable ? handlers : {})}
        />
      ))}
    </>
  );
}
