"use client";

import { create } from "zustand";

import type { ShotRequest } from "@/lib/camera/planner";
import type { Cabin } from "@/lib/types";

export type Mode = "exterior" | "cabin" | "seatFocus" | "seated" | "window";
export type LightingPreset = "boarding" | "cruise" | "sunset" | "night";

export interface CameraController {
  goTo: (req: ShotRequest, label: string) => void;
  pause: () => void;
  resume: () => void;
  skip: () => void;
  reverse: () => void;
  resetLook: () => void;
}

export interface TransitionState {
  active: boolean;
  long: boolean;
  paused: boolean;
  reversing: boolean;
  progress: number;
}

export interface SeatPose {
  recline: boolean;
  bed: boolean;
  tray: boolean;
  door: boolean;
}

interface ExperienceState {
  mode: Mode;
  cabin: Cabin | null;
  focusedSeat: string | null;
  hoveredSeat: string | null;
  label: string;
  transition: TransitionState;
  lighting: LightingPreset;
  /** 0 = midday, 0.5 = golden hour, 1 = night */
  daylight: number;
  timelapse: boolean;
  seatPose: SeatPose;
  reducedMotion: boolean;
  controller: CameraController | null;
  set: (p: Partial<Omit<ExperienceState, "set" | "setTransition" | "setSeatPose" | "reset">>) => void;
  setTransition: (p: Partial<TransitionState>) => void;
  setSeatPose: (p: Partial<SeatPose>) => void;
  reset: () => void;
}

const idleTransition: TransitionState = { active: false, long: false, paused: false, reversing: false, progress: 0 };
const restPose: SeatPose = { recline: false, bed: false, tray: false, door: false };

export const useExperience = create<ExperienceState>()((set) => ({
  mode: "exterior",
  cabin: null,
  focusedSeat: null,
  hoveredSeat: null,
  label: "Exterior",
  transition: idleTransition,
  lighting: "cruise",
  daylight: 0.15,
  timelapse: true,
  seatPose: restPose,
  reducedMotion: false,
  controller: null,
  set: (p) => set(p),
  setTransition: (p) => set((s) => ({ transition: { ...s.transition, ...p } })),
  setSeatPose: (p) => set((s) => ({ seatPose: { ...s.seatPose, ...p } })),
  reset: () =>
    set({
      mode: "exterior",
      cabin: null,
      focusedSeat: null,
      hoveredSeat: null,
      label: "Exterior",
      transition: idleTransition,
      seatPose: restPose,
    }),
}));

/** HUD hotspot buttons, positioned every frame by the scene (projected 3D → screen). */
export const hotspotElements = new Map<string, HTMLElement>();

/** Per-frame values shared between scene components without React re-renders. */
export const frameState = {
  /** signed distance from camera to fuselage skin (m); negative = inside */
  hullDistance: 100,
  deck: "main",
};
