"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { BookingItinerary, PriceTable, StatusBadge } from "@/components/booking/booking-details";
import { RequireSignIn } from "@/components/booking/booking-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import type { Booking } from "@/lib/types";

function Detail() {
  const { id } = useParams<{ id: string }>();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.booking(id).then(setBooking).catch(() => setError(true));
  }, [id]);

  async function cancel() {
    setBusy(true);
    try {
      setBooking(await api.cancelBooking(id));
      toast.success("Booking cancelled. Seats released and a simulated refund recorded.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Cancellation failed.");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="text-mist">This booking could not be found.</p>;
  if (!booking) return <Skeleton className="h-96 rounded-2xl bg-white/5" />;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-4xl">Booking {booking.reference}</h1>
          <StatusBadge status={booking.status} />
        </div>
        <BookingItinerary booking={booking} />
      </div>
      <aside className="space-y-4">
        <section className="rounded-2xl border border-white/10 bg-deep p-5">
          <PriceTable booking={booking} />
        </section>
        {booking.canCancel ? (
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="destructive" className="w-full" disabled={busy}>
                Cancel booking (demo)
              </Button>
            </DialogTrigger>
            <DialogContent className="border-white/10 bg-deep">
              <DialogHeader>
                <DialogTitle className="font-display text-2xl">Cancel booking {booking.reference}?</DialogTitle>
                <DialogDescription>Your seats will be released for other travellers. This demo records a simulated refund — no money moves.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="ghost">Keep booking</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button variant="destructive" onClick={cancel}>
                    Cancel booking
                  </Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : null}
        <Button asChild variant="outline" className="w-full">
          <Link href="/account/bookings">Back to my trips</Link>
        </Button>
      </aside>
    </div>
  );
}

export default function BookingDetailPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <RequireSignIn reason="Sign in to view this booking.">
        <Detail />
      </RequireSignIn>
    </div>
  );
}
