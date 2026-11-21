"use client";

import { BadgeCheck } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { BookingItinerary, PriceTable } from "@/components/booking/booking-details";
import { RequireSignIn, Stepper } from "@/components/booking/booking-ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { localDate, localTime } from "@/lib/format";
import type { Booking } from "@/lib/types";

function Confirmation() {
  const { id } = useParams<{ id: string }>();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    api.booking(id).then(setBooking).catch(() => setError(true));
  }, [id]);
  if (error) return <p className="py-16 text-center text-mist">This booking could not be found.</p>;
  if (!booking) return <Skeleton className="h-96 rounded-2xl bg-white/5" />;
  const first = booking.segments[0].flight;
  return (
    <div className="space-y-8">
      <div className="space-y-3 text-center">
        <BadgeCheck className="mx-auto size-10 text-gold" aria-hidden />
        <h1 className="text-5xl">You&apos;re booked — in our demo.</h1>
        <p className="text-mist">
          Reference <span className="font-semibold tracking-widest text-ivory">{booking.reference}</span>. Nothing has been charged and no ticket has been issued.
        </p>
      </div>

      <div className="mx-auto max-w-3xl overflow-hidden rounded-3xl bg-ivory text-midnight shadow-2xl shadow-black/50" aria-label="Demo boarding pass">
        <div className="flex items-center justify-between bg-midnight px-6 py-3 text-ivory">
          <span className="font-display text-2xl">
            airspace<span className="text-gold">.og</span>
          </span>
          <span className="text-[0.65rem] font-semibold tracking-[0.2em] text-gold uppercase">Demo · not a travel document</span>
        </div>
        <div className="grid gap-6 p-6 sm:grid-cols-[1fr_auto]">
          <div className="flex items-center gap-6">
            <div>
              <p className="font-display text-5xl">{first.origin.iata}</p>
              <p className="text-xs">{first.origin.city}</p>
            </div>
            <div className="h-px flex-1 bg-midnight/30" />
            <div className="text-right">
              <p className="font-display text-5xl">{first.destination.iata}</p>
              <p className="text-xs">{first.destination.city}</p>
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-4 text-xs sm:grid-cols-1">
            <div>
              <dt className="text-midnight/60 uppercase">Flight</dt>
              <dd className="font-semibold">{first.flightNumber}</dd>
            </div>
            <div>
              <dt className="text-midnight/60 uppercase">Departs</dt>
              <dd className="font-semibold">
                {localDate(first.departureLocal)} {localTime(first.departureLocal)}
              </dd>
            </div>
            <div>
              <dt className="text-midnight/60 uppercase">Seats</dt>
              <dd className="font-semibold">{booking.segments[0].seats.map((s) => s.seatCode).join(", ")}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <BookingItinerary booking={booking} />
        <div className="space-y-4">
          <section className="rounded-2xl border border-white/10 bg-deep p-5">
            <PriceTable booking={booking} />
          </section>
          <div className="flex flex-col gap-2">
            <Button asChild>
              <Link href="/account/bookings">View my trips</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/fleet/${first.aircraftCode}`}>Explore the {first.aircraftName} again</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ConfirmationPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <Stepper current={4} />
      </div>
      <RequireSignIn reason="Sign in to view this booking.">
        <Confirmation />
      </RequireSignIn>
    </div>
  );
}
