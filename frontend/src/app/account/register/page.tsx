"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { AuthCard, Field, FormError } from "@/components/account/auth-form";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { safeNext } from "@/lib/format";
import { useSession } from "@/lib/session";

function RegisterForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"), "/");
  const { setSession } = useSession();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 12) {
      setFieldErrors({ password: "Use at least 12 characters." });
      return;
    }
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      setSession(await api.register(email, password, name));
      router.push(next);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(Object.fromEntries(err.fieldErrors.map((f) => [f.field, f.message])));
      } else setError("Registration failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Create your account" subtitle="Save demo bookings and come back to them later.">
      <form onSubmit={submit} className="space-y-4" aria-label="Create account">
        <Field label="Full name" value={name} onChange={setName} autoComplete="name" maxLength={100} error={fieldErrors.fullName} />
        <Field label="E-mail address" type="email" value={email} onChange={setEmail} autoComplete="email" maxLength={254} error={fieldErrors.email} />
        <Field
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          maxLength={128}
          hint="At least 12 characters. A passphrase of several words works well."
          error={fieldErrors.password}
        />
        <FormError message={error} />
        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>
          {busy ? "Creating account…" : "Create account"}
        </Button>
        <p className="text-xs text-mist">
          By creating an account you agree to our demo <Link href="/privacy" className="text-gold underline underline-offset-2">privacy notice</Link>. We store only your name, e-mail and demo bookings.
        </p>
        <p className="text-sm">
          Already have an account?{" "}
          <Link href={`/account/login?next=${encodeURIComponent(next)}`} className="text-gold underline underline-offset-2">
            Sign in
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
