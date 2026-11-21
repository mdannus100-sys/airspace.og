"use client";

import { Check, Lock } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { draftComplete, estimatedTotal, useBookingDraft, type Direction } from "@/lib/booking-store";
import { formatDuration, formatMoney, localDate, localTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { CABIN_LABEL } from "@/lib/types";
import { cn } from "@/lib/utils";

export function useHydrated() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready;
}

const STEPS = ["Flights", "Seats", "Passengers", "Review & pay", "Confirmed"];

export function Stepper({ current }: { current: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" aria-label="Booking progress">
      {STEPS.map((s, i) => (
        <li key={s} className="flex items-center gap-2" aria-current={i === current ? "step" : undefined}>
          <span
            className={cn(
              "grid size-5 place-items-center rounded-full border text-[0.6rem] font-bold",
              i < current ? "border-gold bg-gold text-midnight" : i === current ? "border-gold text-gold" : "border-white/20 text-mist",
            )}
          >
            {i < current ? <Check className="size-3" aria-hidden /> : i + 1}
          </span>
          <span className={cn(i === current ? "text-ivory" : "text-mist")}>{s}</span>
          {i < STEPS.length - 1 ? <span className="h-px w-5 bg-white/15" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

export function DraftSummary({ activeLeg, onContinue, continueLabel = "Continue booking", canContinue }: { activeLeg?: Direction; onContinue?: () => void; continueLabel?: string; canContinue?: boolean }) {
  const d = useBookingDraft();
  const legs: Direction[] = d.tripType === "return" ? ["outbound", "return"] : ["outbound"];
  const complete = canContinue ?? draftComplete(d);
  return (
    <section className="rounded-2xl border border-gold/25 bg-deep p-4" aria-labelledby="summary-title">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="summary-title" className="font-display text-2xl">
          Your trip
        </h2>
        <span className="rounded-full border border-white/10 px-2 py-0.5 text-[0.68rem] text-mist">
          {CABIN_LABEL[d.cabin]} · {d.passengers} {d.passengers === 1 ? "traveller" : "travellers"}
        </span>
      </div>
      <div className="space-y-3">
        {legs.map((leg) => {
          const f = leg === "outbound" ? d.outbound : d.inbound;
          if (!f) return null;
          return (
            <div key={leg} className={cn("rounded-xl border p-3", activeLeg === leg ? "border-gold/50 bg-gold/5" : "border-white/10")}>
              <p className="text-[0.68rem] tracking-[0.2em] text-mist uppercase">{leg === "outbound" ? "Outbound" : "Return"} · {f.flightNumber}</p>
              <p className="mt-1 text-sm">
                <span className="font-semibold">{f.originIata}</span> {localTime(f.departureLocal)} → <span className="font-semibold">{f.destinationIata}</span> {localTime(f.arrivalLocal)}
              </p>
              <p className="text-xs text-mist">
                {localDate(f.departureLocal)} · {formatDuration(f.durationMinutes)} · {f.aircraftName}
              </p>
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Seat assignments">
                {d.seats[leg].map((code, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => d.setActivePassenger(i)}
                      aria-pressed={activeLeg === leg && d.activePassenger === i}
                      className={cn(
                        "rounded-md border px-2 py-1 text-[0.7rem]",
                        code ? "border-gold/60 text-ivory" : "border-dashed border-white/20 text-mist",
                        activeLeg === leg && d.activePassenger === i && "ring-1 ring-gold",
                      )}
                    >
                      P{i + 1}: {code ?? "choose"}
                      {code && d.seatFees[leg][code] ? ` · ${formatMoney(d.seatFees[leg][code])}` : ""}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex items-baseline justify-between border-t border-white/10 pt-3">
        <span className="text-sm text-mist">Estimated total</span>
        <span className="font-display text-3xl">{formatMoney(estimatedTotal(d))}</span>
      </div>
      <p className="mt-1 text-[0.68rem] text-mist">Prices are recalculated by the server when your seats are held.</p>
      {onContinue ? (
        <Button size="lg" className="mt-4 w-full" disabled={!complete} onClick={onContinue}>
          {complete ? continueLabel : "Select a seat for every traveller"}
        </Button>
      ) : null}
    </section>
  );
}

export function RequireSignIn({ children, reason }: { children: React.ReactNode; reason: string }) {
  const { user, loading } = useSession();
  const pathname = usePathname();
  if (loading) return <div className="h-40 animate-pulse rounded-2xl bg-white/5" aria-busy="true" />;
  if (!user)
    return (
      <div className="mx-auto max-w-md space-y-4 rounded-2xl border border-white/10 bg-deep p-6 text-center">
        <Lock className="mx-auto size-6 text-gold" aria-hidden />
        <h1 className="text-3xl">Sign in to continue</h1>
        <p className="text-sm text-mist">{reason}</p>
        <div className="flex justify-center gap-2">
          <Button asChild>
            <Link href={`/account/login?next=${encodeURIComponent(pathname)}`}>Sign in</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/account/register?next=${encodeURIComponent(pathname)}`}>Create account</Link>
          </Button>
        </div>
      </div>
    );
  return <>{children}</>;
}

export function EmptyDraft() {
  return (
    <div className="mx-auto max-w-md space-y-4 py-20 text-center">
      <h1 className="text-4xl">No flights selected yet</h1>
      <p className="text-mist">Search for a flight first — then you can choose seats inside the aircraft.</p>
      <Button asChild>
        <Link href="/">Search flights</Link>
      </Button>
    </div>
  );
}
