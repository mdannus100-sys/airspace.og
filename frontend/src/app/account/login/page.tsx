"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { AuthCard, Field, FormError } from "@/components/account/auth-form";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { safeNext } from "@/lib/format";
import { useSession } from "@/lib/session";

function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"), "/account/bookings");
  const { setSession } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setSession(await api.login(email, password));
      router.push(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Welcome back" subtitle="Sign in to manage your demo bookings.">
      <form onSubmit={submit} className="space-y-4" aria-label="Sign in">
        <Field label="E-mail address" type="email" value={email} onChange={setEmail} autoComplete="email" maxLength={254} />
        <Field label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" maxLength={128} />
        <FormError message={error} />
        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
        <div className="flex justify-between text-sm">
          <Link href="/account/forgot-password" className="text-mist hover:text-ivory">
            Forgot password?
          </Link>
          <Link href={`/account/register?next=${encodeURIComponent(next)}`} className="text-gold hover:text-gold-soft">
            Create an account
          </Link>
        </div>
      </form>
    </AuthCard>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
