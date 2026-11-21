"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { AuthCard, Field, FormError } from "@/components/account/auth-form";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";

export default function ResetPasswordPage() {
  const { refresh } = useSession();
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // The token travels in the URL fragment, which browsers never send to servers or in Referer headers.
    const match = window.location.hash.match(/token=([A-Za-z0-9_-]{20,128})/);
    setToken(match ? match[1] : "");
    if (match) history.replaceState(null, "", window.location.pathname);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setError("The passwords don't match.");
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      setDone((await api.confirmReset(token, password)).detail);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (token === null) return null;
  return (
    <AuthCard title="Choose a new password">
      {done ? (
        <div className="space-y-4" role="status">
          <p>{done}</p>
          <Button asChild>
            <Link href="/account/login">Sign in</Link>
          </Button>
        </div>
      ) : !token ? (
        <p>
          This reset link is missing or malformed.{" "}
          <Link href="/account/forgot-password" className="text-gold">
            Request a new one
          </Link>
          .
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-4" aria-label="Set new password">
          <Field label="New password" type="password" value={password} onChange={setPassword} autoComplete="new-password" maxLength={128} hint="At least 12 characters." />
          <Field label="Confirm new password" type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" maxLength={128} />
          <FormError message={error} />
          <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>
            Update password
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
