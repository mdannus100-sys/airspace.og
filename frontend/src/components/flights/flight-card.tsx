"use client";

import { Plane } from "lucide-react";

import { dayOffset, formatDuration, formatMoney, localTime } from "@/lib/format";
import { CABIN_LABEL, CABIN_ORDER, type Cabin, type FlightOffer } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Props {
  offer: FlightOffer;
  currency: string;
  selectedCabin: Cabin | null;
  lockedCabin: Cabin | null;
  isSelected: boolean;
  onSelect: (cabin: Cabin) => void;
}

export function FlightCard({ offer, currency, selectedCabin, lockedCabin, isSelected, onSelect }: Props) {
  const plus = dayOffset(offer.departureLocal, offer.arrivalLocal);
  const cabins = CABIN_ORDER.map((c) => offer.cabins.find((x) => x.cabin === c)).filter(Boolean);
  return (
    <article
      aria-label={`${offer.flightNumber}, departs ${localTime(offer.departureLocal)}, arrives ${localTime(offer.arrivalLocal)}`}
      className={cn("rounded-2xl border bg-deep p-4 transition sm:p-5", isSelected ? "border-gold shadow-[0_0_0_1px_var(--color-gold)]" : "border-white/10")}
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex min-w-[260px] flex-1 items-center gap-4">
          <div className="text-right">
            <p className="font-display text-3xl leading-none">{localTime(offer.departureLocal)}</p>
            <p className="text-xs tracking-widest text-mist">{offer.origin.iata}</p>
          </div>
          <div className="flex flex-1 flex-col items-center gap-1 text-[0.7rem] text-mist">
            <span>{formatDuration(offer.durationMinutes)}</span>
            <div className="relative h-px w-full bg-gradient-to-r from-white/10 via-gold/70 to-white/10">
              <Plane className="absolute top-1/2 left-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rotate-90 text-gold" aria-hidden />
            </div>
            <span>Non-stop</span>
          </div>
          <div>
            <p className="font-display text-3xl leading-none">
              {localTime(offer.arrivalLocal)}
              {plus > 0 ? <sup className="ml-0.5 text-xs text-gold">+{plus}</sup> : null}
            </p>
            <p className="text-xs tracking-widest text-mist">{offer.destination.iata}</p>
          </div>
        </div>
        <div className="text-xs text-mist">
          <p className="font-semibold text-ivory">{offer.flightNumber}</p>
          <p>{offer.aircraftName}</p>
        </div>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-3" role="group" aria-label={`Fares for ${offer.flightNumber}`}>
        {cabins.map((c) => {
          if (!c) return null;
          const disabled = lockedCabin != null && lockedCabin !== c.cabin;
          const active = isSelected && selectedCabin === c.cabin;
          return (
            <button
              key={c.cabin}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onSelect(c.cabin)}
              className={cn(
                "flex items-center justify-between rounded-xl border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-35",
                active ? "border-gold bg-gold text-midnight" : "border-white/10 hover:border-gold/60",
              )}
            >
              <span>
                <span className="block text-sm font-semibold">{CABIN_LABEL[c.cabin]}</span>
                <span className={cn("block text-[0.7rem]", active ? "text-midnight/70" : "text-mist")}>
                  {c.seatsAvailable < 10 ? `${c.seatsAvailable} seats left` : c.productName}
                </span>
              </span>
              <span className="text-right">
                <span className="block font-display text-xl">{formatMoney(c.fareMinor + c.taxesMinor, currency)}</span>
                <span className={cn("block text-[0.65rem]", active ? "text-midnight/70" : "text-mist")}>per person incl. taxes</span>
              </span>
            </button>
          );
        })}
      </div>
    </article>
  );
}
