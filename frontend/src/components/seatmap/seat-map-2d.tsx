"use client";

import { useMemo, useRef, useState } from "react";

import { formatMoney } from "@/lib/format";
import { CABIN_LABEL, type AircraftDetail, type Cabin, type Section } from "@/lib/types";
import { cn } from "@/lib/utils";

import type { SeatView } from "@/components/experience/seats";

interface Props {
  aircraft: AircraftDetail;
  seats: SeatView[];
  selectableCabin: Cabin | null;
  /** seat code → passenger number (1-based) */
  assigned: Map<string, number>;
  focused: string | null;
  onFocusSeat: (code: string) => void;
  currency?: string;
  className?: string;
}

export function describeSeat(seat: SeatView, currency = "GBP"): string {
  const parts = [`Seat ${seat.code}`, CABIN_LABEL[seat.cabin], seat.position];
  if (seat.features.includes("extra-legroom")) parts.push("extra legroom");
  parts.push(seat.status === "occupied" ? "occupied" : "available");
  if (seat.status !== "occupied" && seat.feeMinor != null) parts.push(seat.feeMinor ? `${formatMoney(seat.feeMinor, currency)} seat fee` : "no seat fee");
  return parts.join(", ");
}

/**
 * Accessible 2D seat map synchronised with the 3D cabin. Arrow keys move between seats (roving focus),
 * Enter/Space opens the seat; every seat has a full text description for screen readers.
 */
export function SeatMap2D({ aircraft, seats, selectableCabin, assigned, focused, onFocusSeat, currency = "GBP", className }: Props) {
  const decks = useMemo(() => [...aircraft.decks].sort((p, q) => q.floorY - p.floorY), [aircraft.decks]);
  const defaultDeck = useMemo(() => {
    if (!selectableCabin) return decks[0].id;
    return aircraft.sections.find((s) => s.cabin === selectableCabin)?.deck ?? decks[0].id;
  }, [aircraft.sections, decks, selectableCabin]);
  const [deckId, setDeckId] = useState(defaultDeck);
  const byCode = useMemo(() => new Map(seats.map((s) => [s.code, s])), [seats]);
  const grid = useRef<HTMLDivElement>(null);
  const [roving, setRoving] = useState<string | null>(null);

  const sections = aircraft.sections.filter((s) => s.deck === deckId).sort((p, q) => p.startStation - q.startStation);
  const rowsOf = (sec: Section) => [...new Set(seats.filter((s) => s.section === sec.index).map((s) => s.row))].sort((p, q) => p - q);
  const orderedCodes = sections.flatMap((sec) => rowsOf(sec).flatMap((row) => sec.groups.join("").split("").map((l) => `${row}${l}`).filter((c) => byCode.has(c))));
  const firstSelectable = orderedCodes.find((c) => byCode.get(c)?.status !== "occupied" && (!selectableCabin || byCode.get(c)?.cabin === selectableCabin));
  const tabStop = roving && orderedCodes.includes(roving) ? roving : focused && orderedCodes.includes(focused) ? focused : firstSelectable;

  function moveFocus(code: string, key: string) {
    const seat = byCode.get(code);
    if (!seat) return;
    const sec = aircraft.sections[seat.section];
    const letters = sec.groups.join("").split("");
    let target: string | undefined;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      const i = letters.indexOf(seat.letter) + (key === "ArrowLeft" ? -1 : 1);
      if (i >= 0 && i < letters.length) target = `${seat.row}${letters[i]}`;
    } else {
      const idx = orderedCodes.indexOf(code);
      const step = key === "ArrowUp" ? -1 : 1;
      // find the same letter in the previous/next row, possibly in the neighbouring section
      for (let j = idx + step; j >= 0 && j < orderedCodes.length; j += step) {
        const cand = byCode.get(orderedCodes[j]);
        if (cand && cand.row !== seat.row && (cand.letter === seat.letter || cand.section !== seat.section)) {
          target = cand.code;
          break;
        }
      }
    }
    if (target && byCode.has(target)) {
      setRoving(target);
      grid.current?.querySelector<HTMLButtonElement>(`[data-seat="${target}"]`)?.focus();
    }
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {decks.length > 1 ? (
        <div role="tablist" aria-label="Deck" className="flex gap-1 self-start rounded-full border border-white/10 p-1 text-xs">
          {decks.map((d) => (
            <button
              key={d.id}
              role="tab"
              aria-selected={deckId === d.id}
              onClick={() => setDeckId(d.id)}
              className={cn("rounded-full px-3 py-1 capitalize", deckId === d.id ? "bg-gold text-midnight" : "text-mist")}
            >
              {d.id} deck
            </button>
          ))}
        </div>
      ) : null}

      <div ref={grid} role="group" aria-label={`${aircraft.name} seat map, ${deckId} deck. Use arrow keys to move between seats.`} className="space-y-5">
        {sections.map((sec) => (
          <section key={sec.index} aria-label={`${CABIN_LABEL[sec.cabin]} rows ${sec.firstRow} to ${sec.lastRow}`} className={cn(selectableCabin && sec.cabin !== selectableCabin && "opacity-45")}>
            <h3 className="mb-2 text-center font-sans text-[0.68rem] font-semibold tracking-[0.22em] text-gold uppercase">
              {CABIN_LABEL[sec.cabin]} · rows {sec.firstRow}–{sec.lastRow}
            </h3>
            <div className="mx-auto flex w-max flex-col gap-1">
              <div className="flex justify-center gap-3 pl-7 text-[0.62rem] text-mist" aria-hidden>
                {sec.groups.map((g) => (
                  <div key={g} className="flex gap-1">
                    {g.split("").map((l) => (
                      <span key={l} className={cn("text-center", sec.cabin === "economy" ? "w-6" : "w-9")}>
                        {l}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
              {rowsOf(sec).map((row) => (
                <div key={row} className="flex items-center gap-3">
                  <span className="w-4 text-right text-[0.62rem] text-mist" aria-hidden>
                    {row}
                  </span>
                  {sec.groups.map((g) => (
                    <div key={g} className="flex gap-1">
                      {g.split("").map((l) => {
                        const code = `${row}${l}`;
                        const seat = byCode.get(code);
                        if (!seat) return <span key={l} className={sec.cabin === "economy" ? "w-6" : "w-9"} />;
                        const occupied = seat.status === "occupied";
                        const other = selectableCabin != null && seat.cabin !== selectableCabin;
                        const pax = assigned.get(code);
                        return (
                          <button
                            key={l}
                            type="button"
                            data-seat={code}
                            tabIndex={tabStop === code ? 0 : -1}
                            aria-label={describeSeat(seat, currency) + (pax ? `, assigned to passenger ${pax}` : "")}
                            aria-pressed={pax != null}
                            aria-current={focused === code ? "true" : undefined}
                            disabled={other}
                            onClick={() => {
                              setRoving(code);
                              onFocusSeat(code);
                            }}
                            onKeyDown={(e) => {
                              if (e.key.startsWith("Arrow")) {
                                e.preventDefault();
                                moveFocus(code, e.key);
                              }
                            }}
                            className={cn(
                              "relative grid place-items-center rounded-md border text-[0.6rem] font-semibold transition",
                              sec.cabin === "economy" ? "h-7 w-6" : "h-10 w-9 rounded-lg",
                              occupied ? "cursor-not-allowed border-transparent bg-white/10 text-white/30" : "border-gold/30 bg-deep hover:border-gold hover:bg-gold/20",
                              seat.features.includes("extra-legroom") && !occupied && "border-sky-300/50",
                              pax != null && "border-gold bg-gold text-midnight",
                              focused === code && "ring-2 ring-ivory ring-offset-1 ring-offset-midnight",
                              other && "cursor-not-allowed",
                            )}
                          >
                            {pax ?? (occupied ? "×" : "")}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[0.7rem] text-mist" aria-label="Seat map legend">
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm border border-gold/30 bg-deep" aria-hidden /> Available
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-gold" aria-hidden /> Your selection
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm bg-white/10" aria-hidden /> Occupied
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm border border-sky-300/60 bg-deep" aria-hidden /> Extra legroom
        </li>
      </ul>
    </div>
  );
}
