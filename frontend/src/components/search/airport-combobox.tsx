"use client";

import { MapPin } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import type { Airport } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Props {
  label: string;
  value: Airport | null;
  onChange: (a: Airport) => void;
  exclude?: string;
  id?: string;
}

/** Airport autocomplete: debounced server search (IATA code, city, airport name or country). */
export function AirportCombobox({ label, value, onChange, exclude, id }: Props) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Airport[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        setResults(await api.airports(query.trim(), ctrl.signal));
      } catch {
        if (!ctrl.signal.aborted) setResults([]);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 140);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, open]);

  const options = results.filter((a) => a.iata !== exclude);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={inputId}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={`${inputId}-list`}
          aria-label={`${label}: ${value ? `${value.city} ${value.iata}` : "choose an airport"}`}
          className="group flex w-full flex-col items-start rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left transition hover:border-gold/50 focus-visible:border-gold"
        >
          <span className="text-[0.68rem] font-semibold tracking-[0.2em] text-mist uppercase">{label}</span>
          {value ? (
            <span className="mt-0.5 flex w-full items-baseline gap-2 truncate">
              <span className="font-display text-2xl text-ivory">{value.city}</span>
              <span className="text-sm font-semibold tracking-widest text-gold">{value.iata}</span>
            </span>
          ) : (
            <span className="mt-0.5 font-display text-2xl text-mist">Select airport</span>
          )}
          {value ? <span className="w-full truncate text-xs text-mist">{value.name}</span> : null}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(92vw,360px)] border-white/10 bg-deep p-0" align="start">
        <Command shouldFilter={false} className="bg-transparent">
          <CommandInput placeholder="City, airport or code…" value={query} onValueChange={setQuery} aria-label={`Search ${label.toLowerCase()} airports`} />
          <CommandList id={`${inputId}-list`}>
            <CommandEmpty>{loading ? "Searching…" : "No airports served by our network match."}</CommandEmpty>
            <CommandGroup>
              {options.map((a) => (
                <CommandItem
                  key={a.iata}
                  value={a.iata}
                  onSelect={() => {
                    onChange(a);
                    setOpen(false);
                    setQuery("");
                  }}
                  className={cn("flex items-start gap-3 py-2", value?.iata === a.iata && "text-gold")}
                >
                  <MapPin className="mt-0.5 size-4 text-gold" aria-hidden />
                  <span className="flex-1">
                    <span className="block text-sm text-ivory">
                      {a.city}, {a.country}
                    </span>
                    <span className="block text-xs text-mist">{a.name}</span>
                  </span>
                  <span className="text-xs font-semibold tracking-widest text-gold">{a.iata}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
