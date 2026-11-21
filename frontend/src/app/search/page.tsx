"use client";

import { ArrowRight, CalendarX2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { FlightCard } from "@/components/flights/flight-card";
import { FlightSearchForm } from "@/components/search/flight-search-form";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import { useBookingDraft } from "@/lib/booking-store";
import { formatMoney, localDate } from "@/lib/format";
import type { Cabin, FlightOffer, SearchResult } from "@/lib/types";

function useSearch(params: { origin: string; destination: string; date: string | null; passengers: number; cabin: Cabin | null }) {
  const [state, setState] = useState<{ loading: boolean; data: SearchResult | null; error: string | null }>({ loading: true, data: null, error: null });
  const { origin, destination, date, passengers, cabin } = params;
  useEffect(() => {
    if (!date) {
      setState({ loading: false, data: null, error: null });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    api
      .search({ origin, destination, date, passengers, cabin })
      .then((data) => !cancelled && setState({ loading: false, data, error: null }))
      .catch((e) => !cancelled && setState({ loading: false, data: null, error: e instanceof ApiError ? e.message : "Search failed." }));
    return () => {
      cancelled = true;
    };
  }, [origin, destination, date, passengers, cabin]);
  return state;
}

function Results() {
  const sp = useSearchParams();
  const router = useRouter();
  const from = (sp.get("from") ?? "LHR").toUpperCase();
  const to = (sp.get("to") ?? "JFK").toUpperCase();
  const depart = sp.get("depart");
  const ret = sp.get("return");
  const trip = sp.get("trip") === "oneway" || !ret ? "oneway" : "return";
  const pax = Math.min(9, Math.max(1, Number(sp.get("pax") ?? 1) || 1));
  const cabinParam = (["economy", "business", "first"] as const).find((c) => c === sp.get("cabin")) ?? null;

  const outbound = useSearch({ origin: from, destination: to, date: depart, passengers: pax, cabin: cabinParam });
  const inbound = useSearch({ origin: to, destination: from, date: trip === "return" ? ret : null, passengers: pax, cabin: cabinParam });

  const [choice, setChoice] = useState<{ out?: { offer: FlightOffer; cabin: Cabin }; back?: { offer: FlightOffer } }>({});
  const cabin = choice.out?.cabin ?? null;
  const draft = useBookingDraft();

  const total = useMemo(() => {
    if (!choice.out || !cabin) return null;
    const fare = (o: FlightOffer) => {
      const c = o.cabins.find((x) => x.cabin === cabin);
      return c ? c.fareMinor + c.taxesMinor : 0;
    };
    return (fare(choice.out.offer) + (choice.back ? fare(choice.back.offer) : 0)) * pax;
  }, [choice, cabin, pax]);

  const ready = choice.out && (trip === "oneway" || choice.back);

  function proceed() {
    if (!choice.out || !cabin) return;
    draft.start({ tripType: trip, cabin, passengers: pax });
    useBookingDraft.getState().selectFlight("outbound", choice.out.offer, cabin);
    if (trip === "return" && choice.back) useBookingDraft.getState().selectFlight("return", choice.back.offer, cabin);
    router.push("/book/seats");
  }

  const backOffers = (inbound.data?.offers ?? []).filter((o) => !cabin || o.cabins.some((c) => c.cabin === cabin));
  const backAfterOut = backOffers.filter((o) => !choice.out || new Date(o.departureAt).getTime() > new Date(choice.out.offer.arrivalAt).getTime() + 2 * 3600_000);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <FlightSearchForm compact defaults={{ from, to, depart: depart ?? undefined, ret: ret ?? undefined, pax, cabin: cabinParam ?? "any", trip }} />

      <LegSection
        title={`${outbound.data?.origin.city ?? from} to ${outbound.data?.destination.city ?? to}`}
        subtitle={depart ? localDate(`${depart}T00:00`) : ""}
        state={outbound}
        render={(offers) =>
          offers.map((o) => (
            <FlightCard
              key={o.id}
              offer={o}
              currency={outbound.data!.currency}
              selectedCabin={cabin}
              lockedCabin={null}
              isSelected={choice.out?.offer.id === o.id}
              onSelect={(c) => setChoice((s) => ({ out: { offer: o, cabin: c }, back: s.back && s.back.offer.cabins.some((x) => x.cabin === c) ? s.back : undefined }))}
            />
          ))
        }
      />

      {trip === "return" ? (
        <LegSection
          title={`${inbound.data?.origin.city ?? to} to ${inbound.data?.destination.city ?? from}`}
          subtitle={ret ? localDate(`${ret}T00:00`) : ""}
          state={{ ...inbound, data: inbound.data ? { ...inbound.data, offers: backAfterOut } : null }}
          hint={!choice.out ? "Choose your outbound fare first — your cabin applies to both flights." : undefined}
          render={(offers) =>
            offers.map((o) => (
              <FlightCard
                key={o.id}
                offer={o}
                currency={inbound.data!.currency}
                selectedCabin={cabin}
                lockedCabin={cabin}
                isSelected={choice.back?.offer.id === o.id}
                onSelect={() => choice.out && setChoice((s) => ({ ...s, back: { offer: o } }))}
              />
            ))
          }
        />
      ) : null}

      <div className="sticky bottom-0 z-30 mt-8 -mx-4 border-t border-white/10 bg-midnight/90 px-4 py-4 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs text-mist">
              {pax} {pax === 1 ? "traveller" : "travellers"} · {trip === "return" ? "Return" : "One way"}
              {cabin ? ` · ${cabin[0].toUpperCase()}${cabin.slice(1)}` : ""}
            </p>
            <p className="font-display text-3xl">{total != null ? formatMoney(total) : "Select a fare"}</p>
            <p className="text-[0.7rem] text-mist">Estimate before seat fees. The final price is calculated securely at review.</p>
          </div>
          <Button size="lg" className="h-12 rounded-full px-6" disabled={!ready} onClick={proceed}>
            Choose seats in 3D <ArrowRight aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}

function LegSection({
  title,
  subtitle,
  state,
  render,
  hint,
}: {
  title: string;
  subtitle: string;
  state: { loading: boolean; data: SearchResult | null; error: string | null };
  render: (offers: FlightOffer[]) => React.ReactNode;
  hint?: string;
}) {
  return (
    <section className="mt-10" aria-label={title} aria-busy={state.loading}>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="text-3xl">{title}</h2>
        <p className="text-sm text-mist">{subtitle}</p>
      </div>
      {hint ? <p className="mb-3 text-sm text-gold-soft">{hint}</p> : null}
      {state.loading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-40 rounded-2xl bg-white/5" />
          ))}
        </div>
      ) : state.error ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          {state.error}
        </p>
      ) : state.data && state.data.offers.length ? (
        <div className="space-y-3">{render(state.data.offers)}</div>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 p-6 text-mist">
          <CalendarX2 className="size-5 text-gold" aria-hidden />
          No flights match on this date. Try another day or cabin — not every route operates daily.
        </div>
      )}
    </section>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-6xl px-4 py-8"><Skeleton className="h-40 rounded-2xl bg-white/5" /></div>}>
      <Results />
    </Suspense>
  );
}
