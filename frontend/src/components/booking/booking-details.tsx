"use client";

import { Plane } from "lucide-react";

import { dayOffset, formatDuration, formatMoney, localDate, localTime } from "@/lib/format";
import { CABIN_LABEL, type Booking } from "@/lib/types";
import { cn } from "@/lib/utils";

export const STATUS_STYLE: Record<Booking["status"], string> = {
  pending: "border-gold/50 text-gold",
  confirmed: "border-emerald-400/50 text-emerald-300",
  cancelled: "border-white/20 text-mist",
  expired: "border-white/20 text-mist",
};

export function StatusBadge({ status }: { status: Booking["status"] }) {
  const label = { pending: "Seats held", confirmed: "Confirmed (demo)", cancelled: "Cancelled", expired: "Hold expired" }[status];
  return <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-semibold", STATUS_STYLE[status])}>{label}</span>;
}

export function BookingItinerary({ booking }: { booking: Booking }) {
  return (
    <div className="space-y-3">
      {booking.segments.map((seg) => {
        const f = seg.flight;
        const plus = dayOffset(f.departureLocal, f.arrivalLocal);
        return (
          <article key={seg.direction} className="rounded-2xl border border-white/10 bg-deep p-4">
            <p className="text-[0.68rem] tracking-[0.2em] text-mist uppercase">
              {seg.direction} · {f.flightNumber} · {localDate(f.departureLocal)}
            </p>
            <div className="mt-2 flex items-center gap-4">
              <div>
                <p className="font-display text-3xl">{localTime(f.departureLocal)}</p>
                <p className="text-xs text-mist">
                  {f.origin.city} ({f.origin.iata})
                </p>
              </div>
              <div className="flex flex-1 flex-col items-center text-[0.7rem] text-mist">
                <span>{formatDuration(f.durationMinutes)}</span>
                <div className="relative my-1 h-px w-full bg-gold/50">
                  <Plane className="absolute top-1/2 left-1/2 size-3.5 -translate-1/2 rotate-90 text-gold" aria-hidden />
                </div>
                <span>{f.aircraftName}</span>
              </div>
              <div className="text-right">
                <p className="font-display text-3xl">
                  {localTime(f.arrivalLocal)}
                  {plus > 0 ? <sup className="text-xs text-gold">+{plus}</sup> : null}
                </p>
                <p className="text-xs text-mist">
                  {f.destination.city} ({f.destination.iata})
                </p>
              </div>
            </div>
            <ul className="mt-3 flex flex-wrap gap-2 text-xs">
              {seg.seats.map((s) => {
                const p = booking.passengers.find((x) => x.position === s.passengerPosition);
                return (
                  <li key={s.seatCode} className="rounded-lg border border-white/10 px-2 py-1">
                    <span className="font-semibold text-gold">{s.seatCode}</span> · {p ? `${p.firstName} ${p.lastName}` : `Passenger ${s.passengerPosition}`}
                  </li>
                );
              })}
            </ul>
          </article>
        );
      })}
    </div>
  );
}

export function PriceTable({ booking }: { booking: Booking }) {
  const pb = booking.priceBreakdown;
  const c = booking.currency;
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Price breakdown calculated by airspace.og</caption>
      <tbody className="[&_td]:py-1.5">
        {pb.segments.map((s) => (
          <tr key={s.direction} className="border-b border-white/5">
            <td className="text-mist">
              {s.flightNumber} {CABIN_LABEL[booking.cabin]} fare × {s.passengers}
            </td>
            <td className="text-right">{formatMoney(s.fareMinor, c)}</td>
          </tr>
        ))}
        <tr className="border-b border-white/5">
          <td className="text-mist">Taxes &amp; charges (illustrative)</td>
          <td className="text-right">{formatMoney(pb.taxesTotalMinor, c)}</td>
        </tr>
        <tr className="border-b border-white/5">
          <td className="text-mist">Seat selection</td>
          <td className="text-right">{pb.seatFeesTotalMinor ? formatMoney(pb.seatFeesTotalMinor, c) : "Complimentary"}</td>
        </tr>
        <tr>
          <td className="pt-3 font-semibold">Total</td>
          <td className="pt-3 text-right font-display text-3xl">{formatMoney(booking.totalMinor, c)}</td>
        </tr>
      </tbody>
    </table>
  );
}
