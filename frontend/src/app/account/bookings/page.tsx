"use client";

import { Luggage } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { StatusBadge } from "@/components/booking/booking-details";
import { RequireSignIn } from "@/components/booking/booking-ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatMoney, localDate, localTime } from "@/lib/format";
import { CABIN_LABEL, type Booking } from "@/lib/types";

function Trips() {
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    api.bookings().then((r) => setBookings(r.bookings)).catch(() => setError(true));
  }, []);
  if (error) return <p className="text-mist">Your trips could not be loaded.</p>;
  if (!bookings) return <Skeleton className="h-64 rounded-2xl bg-white/5" />;
  if (!bookings.length)
    return (
      <div className="space-y-4 rounded-2xl border border-white/10 p-10 text-center">
        <Luggage className="mx-auto size-8 text-gold" aria-hidden />
        <p className="text-mist">No trips yet.</p>
        <Button asChild>
          <Link href="/">Search flights</Link>
        </Button>
      </div>
    );
  return (
    <ul className="space-y-3">
      {bookings.map((b) => {
        const out = b.segments[0].flight;
        const href = b.status === "pending" ? `/book/review/${b.id}` : `/account/bookings/${b.id}`;
        return (
          <li key={b.id}>
            <Link href={href} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-deep p-5 transition hover:border-gold/50">
              <div>
                <div className="flex items-center gap-3">
                  <span className="font-display text-2xl">
                    {out.origin.city} → {out.destination.city}
                    {b.tripType === "return" ? " · return" : ""}
                  </span>
                  <StatusBadge status={b.status} />
                </div>
                <p className="text-sm text-mist">
                  {out.flightNumber} · {localDate(out.departureLocal)} {localTime(out.departureLocal)} · {CABIN_LABEL[b.cabin]} · {b.passengerCount} {b.passengerCount === 1 ? "traveller" : "travellers"}
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-2xl">{formatMoney(b.totalMinor, b.currency)}</p>
                <p className="text-xs tracking-widest text-mist">REF {b.reference}</p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function BookingsPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <p className="eyebrow">Booking history</p>
      <h1 className="mb-6 text-5xl">My trips</h1>
      <RequireSignIn reason="Sign in to see your demo bookings.">
        <Trips />
      </RequireSignIn>
    </div>
  );
}
