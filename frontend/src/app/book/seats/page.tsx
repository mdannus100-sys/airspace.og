"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { DraftSummary, EmptyDraft, Stepper, useHydrated } from "@/components/booking/booking-ui";
import { AircraftExperience } from "@/components/experience/aircraft-experience";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { draftComplete, useBookingDraft, type Direction } from "@/lib/booking-store";
import type { SeatMap } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function SeatsPage() {
  const hydrated = useHydrated();
  const router = useRouter();
  const d = useBookingDraft();
  const [leg, setLeg] = useState<Direction>("outbound");
  const [map, setMap] = useState<SeatMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const flight = leg === "outbound" ? d.outbound : d.inbound;

  useEffect(() => {
    if (!hydrated || !flight) return;
    let cancelled = false;
    setMap(null);
    setError(null);
    api
      .seatMap(flight.id, d.cabin)
      .then((m) => !cancelled && setMap(m))
      .catch(() => !cancelled && setError("The seat map could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [hydrated, flight, d.cabin]);

  const assigned = useMemo(() => {
    const m = new Map<string, number>();
    d.seats[leg].forEach((code, i) => code && m.set(code, i + 1));
    return m;
  }, [d.seats, leg]);

  if (!hydrated) return <Skeleton className="mx-auto my-8 h-[70vh] max-w-[1500px] rounded-2xl bg-white/5" />;
  if (!d.outbound) return <EmptyDraft />;

  const legs: Direction[] = d.tripType === "return" ? ["outbound", "return"] : ["outbound"];
  const legDone = (l: Direction) => d.seats[l].every(Boolean);

  function next() {
    const remaining = legs.find((l) => !legDone(l));
    if (remaining) {
      setLeg(remaining);
      toast.message(`Now choose seats for your ${remaining} flight.`);
      return;
    }
    router.push("/book/passengers");
  }

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Stepper current={1} />
        {legs.length > 1 ? (
          <div role="tablist" aria-label="Flight" className="flex gap-1 rounded-full border border-white/10 p-1 text-sm">
            {legs.map((l) => (
              <button
                key={l}
                role="tab"
                aria-selected={leg === l}
                onClick={() => setLeg(l)}
                className={cn("rounded-full px-4 py-1.5 capitalize", leg === l ? "bg-gold text-midnight" : "text-mist hover:text-ivory")}
              >
                {l} {legDone(l) ? "✓" : ""}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4">
          {error}
        </p>
      ) : !map ? (
        <Skeleton className="h-[72vh] rounded-2xl bg-white/5" />
      ) : (
        <AircraftExperience
          key={`${map.flight.id}`}
          aircraft={map.aircraft}
          seats={map.seats}
          currency={map.currency}
          mode="booking"
          selectableCabin={d.cabin}
          assigned={assigned}
          onSelectSeat={(seat) => {
            d.assignSeat(leg, seat.code, seat.feeMinor ?? 0);
            const slot = useBookingDraft.getState().seats[leg].indexOf(seat.code);
            toast.success(`Seat ${seat.code} selected for passenger ${slot + 1}`);
          }}
          onRemoveSeat={(seat) => d.removeSeat(leg, seat.code)}
          heading={
            <div>
              <p className="eyebrow">
                {leg === "outbound" ? "Outbound" : "Return"} · {map.flight.flightNumber} · {map.flight.origin.city} → {map.flight.destination.city}
              </p>
              <h1 className="text-3xl sm:text-4xl">Choose {d.passengers > 1 ? `${d.passengers} seats` : "your seat"} on the {map.aircraft.name}</h1>
            </div>
          }
          sidebar={<DraftSummary activeLeg={leg} onContinue={next} canContinue={legDone(leg)} continueLabel={draftComplete(d) ? "Continue booking" : "Choose seats on the next flight"} />}
        />
      )}
    </div>
  );
}
