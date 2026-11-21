"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { AircraftExperience } from "@/components/experience/aircraft-experience";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import type { AircraftLayout } from "@/lib/types";

export default function AircraftPage() {
  const { code } = useParams<{ code: string }>();
  const [aircraft, setAircraft] = useState<AircraftLayout | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .aircraft(code)
      .then((a) => {
        setAircraft(a);
        document.title = `${a.name} · airspace.og`;
      })
      .catch((e) => setError(e instanceof ApiError && e.status === 404 ? "We don't operate that aircraft." : "The aircraft could not be loaded."));
  }, [code]);

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-8 sm:px-6">
      {error ? (
        <div className="space-y-4 py-20 text-center">
          <h1 className="text-4xl">{error}</h1>
          <Button asChild>
            <Link href="/fleet">Back to the fleet</Link>
          </Button>
        </div>
      ) : !aircraft ? (
        <Skeleton className="h-[72vh] rounded-2xl bg-white/5" />
      ) : (
        <AircraftExperience
          aircraft={aircraft}
          seats={aircraft.seats}
          mode="explore"
          selectableCabin={null}
          heading={
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="eyebrow">{aircraft.manufacturer} · {aircraft.tagline}</p>
                <h1 className="text-4xl sm:text-5xl">{aircraft.name}</h1>
              </div>
              <dl className="flex gap-6 text-sm">
                {[
                  ["Length", `${aircraft.length} m`],
                  ["Wingspan", `${aircraft.wingspan} m`],
                  ["Range", `${aircraft.rangeKm.toLocaleString("en-GB")} km`],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[0.68rem] tracking-[0.2em] text-mist uppercase">{k}</dt>
                    <dd className="font-display text-xl">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          }
          sidebar={
            <section className="rounded-2xl border border-white/10 bg-deep p-4 text-sm text-mist">
              <p className="mb-2 text-ivory">{aircraft.description}</p>
              <ul className="list-inside list-disc space-y-1">
                {aircraft.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
              <Button asChild className="mt-4 w-full">
                <Link href="/">Search flights on this aircraft</Link>
              </Button>
            </section>
          }
        />
      )}
    </div>
  );
}
