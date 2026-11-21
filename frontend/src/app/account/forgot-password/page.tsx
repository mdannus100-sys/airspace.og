"use client";

import Link from "next/link";
import { useState } from "react";

import { AuthCard, Field, FormError } from "@/components/account/auth-form";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setSent((await api.requestReset(email)).detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Reset your password" subtitle="We'll send a single-use link that expires after 15 minutes.">
      {sent ? (
        <div className="space-y-4" role="status">
          <p>{sent}</p>
          <p className="rounded-lg border border-gold/30 bg-gold/10 p-3 text-xs text-mist">
            Demo note: no e-mail service is connected. When running locally, the reset link is printed in the API server&apos;s log.
          </p>
          <Link href="/account/login" className="text-sm text-gold">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" aria-label="Request password reset">
          <Field label="E-mail address" type="email" value={email} onChange={setEmail} autoComplete="email" maxLength={254} />
          <FormError message={error} />
          <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
