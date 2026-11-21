"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { CABIN_LABEL, type AircraftSummary } from "@/lib/types";

export function FleetGrid() {
  const [fleet, setFleet] = useState<AircraftSummary[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    api.aircraftList().then(setFleet).catch(() => setError(true));
  }, []);
  if (error) return <p className="text-sm text-mist">The fleet could not be loaded. Is the API running?</p>;
  if (!fleet)
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-64 rounded-2xl bg-white/5" />
        ))}
      </div>
    );
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {fleet.map((a) => (
        <li key={a.code}>
          <Link
            href={`/fleet/${a.code}`}
            className="group flex h-full flex-col justify-between rounded-2xl border border-white/10 bg-midnight p-5 transition hover:-translate-y-0.5 hover:border-gold/50"
          >
            <div className="space-y-2">
              <p className="eyebrow">{a.manufacturer}</p>
              <h3 className="text-3xl leading-tight">{a.name.replace(`${a.manufacturer} `, "")}</h3>
              <p className="text-sm text-gold-soft italic">{a.tagline}</p>
              <p className="line-clamp-3 text-sm text-mist">{a.description}</p>
            </div>
            <div className="mt-5 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {a.cabins.map((c) => (
                  <span key={c} className="rounded-full border border-white/10 px-2 py-0.5 text-[0.68rem] text-mist">
                    {CABIN_LABEL[c]} · {a.seatCounts[c]}
                  </span>
                ))}
              </div>
              <span className="text-sm text-gold group-hover:text-gold-soft">Explore in 3D →</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
