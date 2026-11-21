"use client";

import { ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { DraftSummary, EmptyDraft, RequireSignIn, Stepper, useHydrated } from "@/components/booking/booking-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api, newIdempotencyKey } from "@/lib/api";
import { draftComplete, useBookingDraft, type PassengerName } from "@/lib/booking-store";

const NAME_RE = /^[\p{L}][\p{L} '.-]{0,49}$/u;

export default function PassengersPage() {
  const hydrated = useHydrated();
  const router = useRouter();
  const d = useBookingDraft();
  const [names, setNames] = useState<PassengerName[]>(() =>
    Array.from({ length: useBookingDraft.getState().passengers }, (_, i) => useBookingDraft.getState().names[i] ?? { firstName: "", lastName: "" }),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (!hydrated) return null;
  if (!d.outbound) return <EmptyDraft />;
  if (!draftComplete(d))
    return (
      <div className="mx-auto max-w-md space-y-4 py-20 text-center">
        <h1 className="text-4xl">Choose your seats first</h1>
        <p className="text-mist">Every traveller needs a seat on each flight before we can hold them.</p>
        <Button onClick={() => router.push("/book/seats")}>Back to seat selection</Button>
      </div>
    );

  function validate(): boolean {
    const e: Record<string, string> = {};
    names.forEach((n, i) => {
      for (const k of ["firstName", "lastName"] as const) {
        const v = n[k].trim().replace(/\s+/g, " ");
        if (!v) e[`${i}.${k}`] = "Required";
        else if (!NAME_RE.test(v)) e[`${i}.${k}`] = "Letters, spaces, hyphens, apostrophes and full stops only";
      }
    });
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!validate() || busy) return;
    const clean = names.map((n) => ({ firstName: n.firstName.trim().replace(/\s+/g, " "), lastName: n.lastName.trim().replace(/\s+/g, " ") }));
    d.setNames(clean);
    const payload = {
      tripType: d.tripType,
      cabin: d.cabin,
      segments: [
        { flightId: d.outbound!.id, direction: "outbound", seats: d.seats.outbound },
        ...(d.tripType === "return" && d.inbound ? [{ flightId: d.inbound.id, direction: "return", seats: d.seats.return }] : []),
      ],
      passengers: clean,
    };
    // Reuse the idempotency key for an identical retry (double-click, flaky network) so only one hold is created.
    const hash = JSON.stringify(payload);
    const key = d.lastSubmit?.hash === hash ? d.lastSubmit.key : newIdempotencyKey();
    d.setLastSubmit({ hash, key });
    setBusy(true);
    try {
      const booking = await api.createBooking(payload, key);
      d.setPending(booking.id);
      router.push(`/book/review/${booking.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        toast.error(e.message, { action: { label: "Change seats", onClick: () => router.push("/book/seats") } });
        d.setLastSubmit(null);
      } else if (e instanceof ApiError && e.status === 422) {
        toast.error(e.fieldErrors[0]?.message ?? e.message);
      } else {
        toast.error(e instanceof Error ? e.message : "Could not hold your seats.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Stepper current={2} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        <RequireSignIn reason="Bookings are saved to your account so you can review or cancel them later.">
          <form onSubmit={submit} noValidate className="space-y-6" aria-labelledby="pax-title">
            <div>
              <h1 id="pax-title" className="text-4xl">
                Who&apos;s travelling?
              </h1>
              <p className="mt-2 flex items-center gap-2 text-sm text-mist">
                <ShieldCheck className="size-4 text-gold" aria-hidden /> We only ask for names. No passport, date of birth or payment details — this is a demo.
              </p>
            </div>
            {names.map((n, i) => (
              <fieldset key={i} className="grid gap-4 rounded-2xl border border-white/10 bg-deep p-5 sm:grid-cols-2">
                <legend className="px-2 text-sm font-semibold text-gold">
                  Passenger {i + 1} · seat {d.seats.outbound[i]}
                  {d.tripType === "return" ? ` / ${d.seats.return[i]}` : ""}
                </legend>
                {(["firstName", "lastName"] as const).map((k) => {
                  const id = `p${i}-${k}`;
                  const err = errors[`${i}.${k}`];
                  return (
                    <div key={k} className="space-y-1.5">
                      <Label htmlFor={id}>{k === "firstName" ? "First name(s)" : "Last name"}</Label>
                      <Input
                        id={id}
                        autoComplete={i === 0 ? (k === "firstName" ? "given-name" : "family-name") : "off"}
                        maxLength={50}
                        value={n[k]}
                        aria-invalid={!!err}
                        aria-describedby={err ? `${id}-err` : undefined}
                        onChange={(e) => setNames((all) => all.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))}
                        className="h-11 bg-midnight"
                      />
                      {err ? (
                        <p id={`${id}-err`} className="text-xs text-destructive">
                          {err}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </fieldset>
            ))}
            <Button type="submit" size="lg" className="h-12 w-full rounded-full sm:w-auto sm:px-8" disabled={busy}>
              {busy ? "Holding your seats…" : "Hold seats & review"}
            </Button>
          </form>
        </RequireSignIn>
        <DraftSummary />
      </div>
    </div>
  );
}
