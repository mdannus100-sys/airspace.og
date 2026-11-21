"use client";

import { ArrowLeftRight, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { addDays, isoDate } from "@/lib/format";
import type { Airport, Cabin } from "@/lib/types";
import { cn } from "@/lib/utils";

import { AirportCombobox } from "./airport-combobox";

export interface SearchDefaults {
  from?: string;
  to?: string;
  depart?: string;
  ret?: string;
  pax?: number;
  cabin?: Cabin | "any";
  trip?: "oneway" | "return";
}

const SCHEDULE_DAYS = 118;

export function FlightSearchForm({ defaults = {}, compact = false }: { defaults?: SearchDefaults; compact?: boolean }) {
  const router = useRouter();
  const today = isoDate(new Date());
  const [trip, setTrip] = useState<"oneway" | "return">(defaults.trip ?? "return");
  const [from, setFrom] = useState<Airport | null>(null);
  const [to, setTo] = useState<Airport | null>(null);
  const [depart, setDepart] = useState(defaults.depart ?? addDays(today, 7));
  const [ret, setRet] = useState(defaults.ret ?? addDays(today, 14));
  const [pax, setPax] = useState(String(defaults.pax ?? 1));
  const [cabin, setCabin] = useState<Cabin | "any">(defaults.cabin ?? "any");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Resolve default airports (codes in the URL or LHR → JFK) into full airport records.
    let cancelled = false;
    (async () => {
      const [f, t] = await Promise.all([api.airports(defaults.from ?? "LHR"), api.airports(defaults.to ?? "JFK")]).catch(() => [[], []]);
      if (cancelled) return;
      setFrom((cur) => cur ?? f.find((a) => a.iata === (defaults.from ?? "LHR")) ?? null);
      setTo((cur) => cur ?? t.find((a) => a.iata === (defaults.to ?? "JFK")) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [defaults.from, defaults.to]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!from || !to) return setError("Choose both airports.");
    if (from.iata === to.iata) return setError("Origin and destination must be different.");
    if (depart < today) return setError("Departure date can't be in the past.");
    if (trip === "return" && ret < depart) return setError("Return must be on or after the departure date.");
    setError(null);
    const q = new URLSearchParams({ from: from.iata, to: to.iata, depart, pax, trip });
    if (trip === "return") q.set("return", ret);
    if (cabin !== "any") q.set("cabin", cabin);
    router.push(`/search?${q}`);
  }

  const maxDate = addDays(today, SCHEDULE_DAYS);
  const field = "rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3";

  return (
    <form onSubmit={submit} aria-label="Search flights" className={cn("glass rounded-2xl border border-white/10 p-4 shadow-2xl shadow-black/40 sm:p-5", compact && "p-3 sm:p-4")}>
      <fieldset className="mb-4 flex gap-1 rounded-full border border-white/10 p-1 text-sm" aria-label="Trip type">
        <legend className="sr-only">Trip type</legend>
        {(["return", "oneway"] as const).map((t) => (
          <label
            key={t}
            className={cn(
              "cursor-pointer rounded-full px-4 py-1.5 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold",
              trip === t ? "bg-gold text-midnight" : "text-mist hover:text-ivory",
            )}
          >
            <input type="radio" name="trip" value={t} checked={trip === t} onChange={() => setTrip(t)} className="sr-only" />
            {t === "return" ? "Return" : "One way"}
          </label>
        ))}
      </fieldset>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-stretch">
        <AirportCombobox label="From" value={from} onChange={setFrom} exclude={to?.iata} />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Swap origin and destination"
          className="self-center justify-self-center rounded-full border border-white/10"
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
        >
          <ArrowLeftRight aria-hidden />
        </Button>
        <AirportCombobox label="To" value={to} onChange={setTo} exclude={from?.iata} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.7fr_0.8fr_0.9fr_auto]">
        <div className={cn(field, "grid grid-cols-2 gap-3 sm:col-span-2 lg:col-span-1")}>
          <div>
            <Label htmlFor="depart" className="text-[0.68rem] font-semibold tracking-[0.2em] text-mist uppercase">
              Depart
            </Label>
            <input id="depart" type="date" required min={today} max={maxDate} value={depart} onChange={(e) => setDepart(e.target.value)} className="mt-1 w-full bg-transparent text-ivory [color-scheme:dark] focus:outline-none" />
          </div>
          <div className={cn(trip === "oneway" && "opacity-40")}>
            <Label htmlFor="return" className="text-[0.68rem] font-semibold tracking-[0.2em] text-mist uppercase">
              Return
            </Label>
            <input id="return" type="date" min={depart} max={maxDate} value={ret} disabled={trip === "oneway"} onChange={(e) => setRet(e.target.value)} className="mt-1 w-full bg-transparent text-ivory [color-scheme:dark] focus:outline-none disabled:cursor-not-allowed" />
          </div>
        </div>

        <div className={field}>
          <Label htmlFor="pax" className="text-[0.68rem] font-semibold tracking-[0.2em] text-mist uppercase">
            Travellers
          </Label>
          <Select value={pax} onValueChange={setPax}>
            <SelectTrigger id="pax" className="mt-1 h-auto w-full border-0 bg-transparent p-0 text-ivory shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 9 }, (_, i) => String(i + 1)).map((n) => (
                <SelectItem key={n} value={n}>
                  {n} {n === "1" ? "adult" : "adults"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className={field}>
          <Label htmlFor="cabin" className="text-[0.68rem] font-semibold tracking-[0.2em] text-mist uppercase">
            Cabin
          </Label>
          <Select value={cabin} onValueChange={(v) => setCabin(v as Cabin | "any")}>
            <SelectTrigger id="cabin" className="mt-1 h-auto w-full border-0 bg-transparent p-0 text-ivory shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Any cabin</SelectItem>
              <SelectItem value="economy">Economy</SelectItem>
              <SelectItem value="business">Business</SelectItem>
              <SelectItem value="first">First</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Button type="submit" size="lg" className="h-auto min-h-12 rounded-xl px-6 text-base sm:col-span-2 lg:col-span-1">
          <Search aria-hidden /> Search
        </Button>
      </div>
      </div>
      <p role="alert" aria-live="polite" className="mt-2 min-h-5 text-sm text-destructive">
        {error}
      </p>
    </form>
  );
}
