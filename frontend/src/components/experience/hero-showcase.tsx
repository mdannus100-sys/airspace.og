"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { AircraftLayout } from "@/lib/types";

import { webglAvailable } from "./aircraft-experience";

const Scene = dynamic(() => import("./scene"), { ssr: false });

/** Slowly orbiting 777 behind the homepage hero. Decorative: hidden from assistive tech. */
export function HeroShowcase() {
  const [aircraft, setAircraft] = useState<AircraftLayout | null>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = window.matchMedia("(max-width: 640px)").matches;
    if (reduced || small || !webglAvailable()) return;
    let cancelled = false;
    const start = () =>
      api
        .aircraft("B77W")
        .then((a) => {
          if (!cancelled) {
            setAircraft(a);
            setEnabled(true);
          }
        })
        .catch(() => undefined);
    const idle = typeof window.requestIdleCallback === "function";
    const id = idle ? window.requestIdleCallback(start, { timeout: 1500 }) : globalThis.setTimeout(start, 400);
    return () => {
      cancelled = true;
      if (idle) window.cancelIdleCallback(id as number);
      else clearTimeout(id as number);
    };
  }, []);

  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <div className="hero-sky absolute inset-0" />
      {enabled && aircraft ? (
        <div className="absolute inset-0 animate-in fade-in duration-1000">
          <Scene aircraft={aircraft} showcase />
        </div>
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-b from-midnight/30 via-transparent to-midnight" />
      <div className="absolute inset-0 bg-gradient-to-r from-midnight/85 via-midnight/30 to-transparent" />
    </div>
  );
}
