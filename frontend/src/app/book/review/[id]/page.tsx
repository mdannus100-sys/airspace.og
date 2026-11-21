"use client";

import { CreditCard, Loader2, ShieldAlert, TimerReset } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { BookingItinerary, PriceTable, StatusBadge } from "@/components/booking/booking-details";
import { RequireSignIn, Stepper } from "@/components/booking/booking-ui";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api, newIdempotencyKey } from "@/lib/api";
import { useBookingDraft } from "@/lib/booking-store";
import type { Booking } from "@/lib/types";

function useCountdown(until: string | null) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!until) return setLeft(null);
    const tick = () => setLeft(Math.max(0, Math.floor((Date.parse(until) - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [until]);
  return left;
}

function Review() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const [phase, setPhase] = useState<"idle" | "processing">("idle");
  const confirmKey = useRef(newIdempotencyKey());
  const left = useCountdown(booking?.status === "pending" ? booking.holdExpiresAt : null);

  const load = useCallback(() => {
    api
      .booking(id)
      .then((b) => {
        if (b.status === "confirmed") router.replace(`/book/confirmation/${b.id}`);
        setBooking(b);
      })
      .catch((e) => setError(e instanceof ApiError && e.status === 404 ? "We couldn't find that booking." : "The booking could not be loaded."));
  }, [id, router]);

  useEffect(load, [load]);
  useEffect(() => {
    if (left === 0) load();
  }, [left, load]);

  async function pay() {
    if (!ack || phase !== "idle") return;
    setPhase("processing");
    // A short, honest pause to make the simulated authorisation feel deliberate. Nothing is charged.
    await new Promise((r) => setTimeout(r, 900));
    try {
      const b = await api.confirmBooking(id, confirmKey.current);
      useBookingDraft.getState().reset();
      router.push(`/book/confirmation/${b.id}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Checkout failed. Please try again.");
      setPhase("idle");
      load();
    }
  }

  if (error)
    return (
      <div className="py-16 text-center">
        <h1 className="mb-4 text-4xl">{error}</h1>
        <Button asChild>
          <Link href="/account/bookings">My trips</Link>
        </Button>
      </div>
    );
  if (!booking) return <Skeleton className="h-96 rounded-2xl bg-white/5" />;

  const expired = booking.status === "expired" || (booking.status === "pending" && left === 0);
  const mm = left != null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "";

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-4xl">Review your trip</h1>
          <StatusBadge status={booking.status} />
          <span className="text-sm text-mist">Ref {booking.reference}</span>
        </div>
        <BookingItinerary booking={booking} />
      </div>
      <aside className="space-y-4">
        <section className="rounded-2xl border border-gold/25 bg-deep p-5" aria-labelledby="price-title">
          <h2 id="price-title" className="mb-3 font-display text-2xl">
            Price
          </h2>
          <PriceTable booking={booking} />
          <p className="mt-2 text-[0.7rem] text-mist">Calculated by our server from the fictional fare tables — the browser never sets prices.</p>
        </section>

        {booking.status === "pending" && !expired ? (
          <section className="space-y-4 rounded-2xl border border-white/10 bg-deep p-5" aria-labelledby="checkout-title">
            <div className="flex items-center justify-between">
              <h2 id="checkout-title" className="font-display text-2xl">
                Simulated checkout
              </h2>
              <span className="flex items-center gap-1 text-sm text-gold" aria-live="polite">
                <TimerReset className="size-4" aria-hidden /> Seats held for {mm}
              </span>
            </div>
            <div className="flex gap-3 rounded-xl border border-gold/30 bg-gold/10 p-3 text-sm">
              <ShieldAlert className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden />
              <p>
                <strong>Demo Experience — No Real Tickets Issued.</strong> No card details are requested or stored. Confirming simulates an approved payment.
              </p>
            </div>
            <label className="flex items-start gap-3 text-sm">
              <Checkbox checked={ack} onCheckedChange={(v) => setAck(v === true)} aria-describedby="ack-help" className="mt-0.5" />
              <span id="ack-help">I understand this is a demonstration: no flight, ticket or payment is real.</span>
            </label>
            <Button size="lg" className="h-12 w-full rounded-full" disabled={!ack || phase !== "idle"} onClick={pay}>
              {phase === "processing" ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden /> Authorising (simulated)…
                </>
              ) : (
                <>
                  <CreditCard aria-hidden /> Confirm simulated payment
                </>
              )}
            </Button>
          </section>
        ) : expired ? (
          <section className="space-y-3 rounded-2xl border border-white/10 bg-deep p-5">
            <h2 className="font-display text-2xl">Your seat hold expired</h2>
            <p className="text-sm text-mist">Seats are held for 15 minutes. They&apos;ve been released — choose again to continue.</p>
            <Button asChild className="w-full">
              <Link href="/book/seats">Choose seats again</Link>
            </Button>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

export default function ReviewPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <Stepper current={3} />
      </div>
      <RequireSignIn reason="Sign in to review this booking.">
        <Review />
      </RequireSignIn>
    </div>
  );
}
