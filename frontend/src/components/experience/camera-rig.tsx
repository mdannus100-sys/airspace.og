"use client";

/**
 * The camera director. The user chooses a destination; this component decides how to get there:
 * spline path from the planner, GSAP-driven progress with cinematic easing, quaternion blending,
 * interruptible / pausable / reversible / skippable transitions, constrained free-look and a
 * collision-safe exterior orbit. No WASD, no walking.
 */
import { useFrame, useThree } from "@react-three/fiber";
import gsap from "gsap";
import { useEffect, useRef } from "react";
import { Euler, PerspectiveCamera, Quaternion, Vector3 } from "three";

import { hullDistance } from "@/lib/aircraft/geometry";
import {
  DEFAULT_ORBIT,
  NavModel,
  defaultOrbitRadius,
  lookQuaternion,
  minOrbitRadius,
  orbitCenter,
  orbitPosition,
  orientationAt,
  transitionDuration,
  type Place,
  type ShotRequest,
} from "@/lib/camera/planner";

import { frameState, useExperience, type CameraController } from "./store";

interface Snapshot {
  mode: ReturnType<typeof useExperience.getState>["mode"];
  label: string;
  cabin: ReturnType<typeof useExperience.getState>["cabin"];
  focusedSeat: string | null;
  quaternion: Quaternion;
  place: Place;
  orbit: { az: number; el: number; r: number };
  fov: number;
  look: { yaw: number; pitch: number };
}

const euler = new Euler(0, 0, 0, "YXZ");
const damp = (current: number, target: number, rate: number, dt: number) => current + (target - current) * (1 - Math.exp(-rate * dt));

export function CameraRig({ nav, showcase = false }: { nav: NavModel; showcase?: boolean }) {
  const { camera, gl } = useThree();
  const cam = camera as PerspectiveCamera;
  const a = nav.aircraft;

  const s = useRef({
    tween: null as gsap.core.Tween | null,
    place: { kind: "exterior" } as Place,
    baseQ: new Quaternion(),
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    limits: { yaw: 0, pitch: 0 },
    orbit: { az: DEFAULT_ORBIT.azimuth, el: DEFAULT_ORBIT.elevation, r: defaultOrbitRadius(a) },
    orbitTarget: { az: DEFAULT_ORBIT.azimuth, el: DEFAULT_ORBIT.elevation, r: defaultOrbitRadius(a) },
    fovTarget: 38,
    lastInput: 0,
    pointers: new Map<number, { x: number; y: number }>(),
    pinch: 0,
    lastProgressPush: 0,
  });

  // ------------------------------------------------------------------ initial framing
  useEffect(() => {
    const st = s.current;
    const r = defaultOrbitRadius(a);
    st.orbit = { az: DEFAULT_ORBIT.azimuth, el: DEFAULT_ORBIT.elevation, r: showcase ? r * 0.92 : r * 1.25 };
    st.orbitTarget = { az: DEFAULT_ORBIT.azimuth, el: DEFAULT_ORBIT.elevation, r: showcase ? r * 0.92 : r };
    st.place = { kind: "exterior" };
    cam.position.copy(orbitPosition(a, st.orbit.az, st.orbit.el, st.orbit.r));
    cam.lookAt(orbitCenter(a));
    cam.fov = 38;
    cam.near = 0.05;
    cam.far = 3000;
    cam.updateProjectionMatrix();
  }, [a, cam, showcase]);

  // ------------------------------------------------------------------ controller
  useEffect(() => {
    if (showcase) return;
    const st = s.current;
    const store = useExperience.getState;

    const snapshot = (): Snapshot => {
      const x = store();
      return {
        mode: x.mode,
        label: x.label,
        cabin: x.cabin,
        focusedSeat: x.focusedSeat,
        quaternion: cam.quaternion.clone(),
        place: st.place,
        orbit: { ...st.orbit },
        fov: cam.fov,
        look: { ...st.limits },
      };
    };

    let previous: Snapshot | null = null;

    const settleExterior = () => {
      const v = cam.position.clone().sub(orbitCenter(a));
      const r = v.length();
      st.orbit = { az: Math.atan2(v.x, v.z), el: Math.asin(v.y / r), r };
      st.orbitTarget = { ...st.orbit };
    };

    const goTo: CameraController["goTo"] = (req: ShotRequest) => {
      const to = nav.shot(req);
      st.tween?.kill();
      previous = snapshot();
      const fromPlace = nav.locate(cam.position);
      const from = { pose: { position: cam.position.clone(), target: cam.position.clone().add(new Vector3(0, 0, -1).applyQuaternion(cam.quaternion)) }, place: fromPlace };
      const path = nav.plan(from, to);
      const q0 = cam.quaternion.clone();
      const q1 = lookQuaternion(to.pose.position, to.pose.target);
      const fov0 = cam.fov;
      const reduced = store().reducedMotion;
      const duration = transitionDuration(path, reduced);

      const arrive = () => {
        st.tween = null;
        st.place = to.place;
        st.baseQ.copy(q1);
        st.yaw = st.pitch = st.targetYaw = st.targetPitch = 0;
        st.limits = to.look;
        st.fovTarget = to.fov;
        if (to.place.kind === "exterior") settleExterior();
        store().setTransition({ active: false, paused: false, reversing: false, progress: 1 });
      };

      if (duration === 0) {
        // Reduced motion: cut (the HUD cross-fades) instead of flying.
        cam.position.copy(to.pose.position);
        cam.quaternion.copy(q1);
        cam.fov = to.fov;
        cam.updateProjectionMatrix();
        arrive();
        return;
      }

      const progress = { u: 0 };
      store().setTransition({ active: true, long: duration >= 2.2, paused: false, reversing: false, progress: 0 });
      st.tween = gsap.to(progress, {
        u: 1,
        duration,
        ease: path.kind === "entry" || path.kind === "exit" ? "power3.inOut" : "power2.inOut",
        onUpdate: () => {
          const u = progress.u;
          path.curve.getPointAt(Math.min(1, Math.max(0, u)), cam.position);
          orientationAt(path, u, q0, q1, cam.quaternion);
          cam.fov = fov0 + (to.fov - fov0) * u;
          cam.updateProjectionMatrix();
          const now = performance.now();
          if (now - st.lastProgressPush > 90) {
            st.lastProgressPush = now;
            store().setTransition({ progress: u });
          }
        },
        onComplete: arrive,
        onReverseComplete: () => {
          st.tween = null;
          if (previous) {
            st.place = previous.place;
            st.baseQ.copy(previous.quaternion);
            st.limits = previous.look;
            st.fovTarget = previous.fov;
            if (previous.place.kind === "exterior") settleExterior();
            store().set({ mode: previous.mode, label: previous.label, cabin: previous.cabin, focusedSeat: previous.focusedSeat });
          }
          store().setTransition({ active: false, paused: false, reversing: false, progress: 0 });
        },
      });
    };

    const controller: CameraController = {
      goTo,
      pause: () => {
        st.tween?.pause();
        store().setTransition({ paused: true });
      },
      resume: () => {
        st.tween?.resume();
        store().setTransition({ paused: false });
      },
      skip: () => {
        st.tween?.progress(1);
      },
      reverse: () => {
        if (!st.tween) return;
        st.tween.reverse();
        st.tween.resume();
        store().setTransition({ reversing: true, paused: false });
      },
      resetLook: () => {
        st.targetYaw = st.targetPitch = 0;
        st.orbitTarget = { az: DEFAULT_ORBIT.azimuth, el: DEFAULT_ORBIT.elevation, r: defaultOrbitRadius(a) };
      },
    };
    useExperience.setState({ controller });
    return () => {
      st.tween?.kill();
      useExperience.setState({ controller: null });
    };
  }, [a, cam, nav, showcase]);

  // ------------------------------------------------------------------ input: drag / touch / wheel / keys
  useEffect(() => {
    if (showcase) return;
    const el = gl.domElement;
    const st = s.current;
    el.style.touchAction = "none";

    const look = (dx: number, dy: number) => {
      st.lastInput = performance.now();
      if (st.tween) return;
      if (st.place.kind === "exterior") {
        st.orbitTarget.az -= dx * 0.005;
        st.orbitTarget.el = Math.min(0.85, Math.max(-0.1, st.orbitTarget.el + dy * 0.004));
      } else {
        const k = cam.fov / 60;
        st.targetYaw += dx * 0.0042 * k;
        st.targetPitch += dy * 0.0036 * k;
        if (st.limits.yaw < Math.PI) st.targetYaw = Math.max(-st.limits.yaw, Math.min(st.limits.yaw, st.targetYaw));
        st.targetPitch = Math.max(-st.limits.pitch, Math.min(st.limits.pitch, st.targetPitch));
      }
    };
    const zoom = (delta: number) => {
      st.lastInput = performance.now();
      if (st.tween) return;
      if (st.place.kind === "exterior") {
        st.orbitTarget.r = Math.min(defaultOrbitRadius(a) * 1.6, Math.max(minOrbitRadius(a), st.orbitTarget.r * (1 + delta * 0.0012)));
      } else {
        st.fovTarget = Math.min(78, Math.max(38, st.fovTarget + delta * 0.03));
      }
    };

    const down = (e: PointerEvent) => {
      st.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      if (st.pointers.size === 2) {
        const [p, q] = [...st.pointers.values()];
        st.pinch = Math.hypot(p.x - q.x, p.y - q.y);
      }
    };
    const move = (e: PointerEvent) => {
      const prev = st.pointers.get(e.pointerId);
      if (!prev) return;
      st.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (st.pointers.size === 2) {
        const [p, q] = [...st.pointers.values()];
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        zoom((st.pinch - d) * 3);
        st.pinch = d;
        return;
      }
      look(e.clientX - prev.x, e.clientY - prev.y);
    };
    const up = (e: PointerEvent) => {
      st.pointers.delete(e.pointerId);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(e.deltaY);
    };
    const nudge = (e: Event) => {
      const { dx, dy, zoom: z } = (e as CustomEvent<{ dx: number; dy: number; zoom?: number }>).detail;
      if (z) zoom(z);
      else look(dx, dy);
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("aso:look", nudge);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("aso:look", nudge);
    };
  }, [a, cam, gl, showcase]);

  // ------------------------------------------------------------------ per-frame
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const st = s.current;
    const reduced = useExperience.getState().reducedMotion;

    if (!st.tween) {
      if (st.place.kind === "exterior") {
        const idle = performance.now() - st.lastInput > 2500;
        if ((idle || showcase) && !reduced) st.orbitTarget.az += dt * (showcase ? 0.05 : 0.035);
        st.orbit.az = damp(st.orbit.az, st.orbitTarget.az, 4, dt);
        st.orbit.el = damp(st.orbit.el, st.orbitTarget.el, 4, dt);
        st.orbit.r = damp(st.orbit.r, st.orbitTarget.r, 3, dt);
        const p = orbitPosition(a, st.orbit.az, st.orbit.el, st.orbit.r);
        cam.position.copy(nav.collidesOutside(p, 2) ? nav.pushOutside(p, 2.5) : p);
        cam.lookAt(orbitCenter(a));
      } else {
        st.yaw = damp(st.yaw, st.targetYaw, 9, dt);
        st.pitch = damp(st.pitch, st.targetPitch, 9, dt);
        euler.setFromQuaternion(st.baseQ, "YXZ");
        euler.y += st.yaw;
        euler.x = Math.max(-1.25, Math.min(1.25, euler.x + st.pitch));
        euler.z = 0;
        cam.quaternion.setFromEuler(euler);
        // Collision safety net: an interior camera can never leave the cabin volume.
        cam.position.copy(nav.clampInterior(cam.position, st.place.deck));
      }
      if (Math.abs(cam.fov - st.fovTarget) > 0.01) {
        cam.fov = damp(cam.fov, st.fovTarget, 6, dt);
        cam.updateProjectionMatrix();
      }
    }
    frameState.hullDistance = hullDistance(a, cam.position.x, cam.position.y, cam.position.z);
  });

  return null;
}
