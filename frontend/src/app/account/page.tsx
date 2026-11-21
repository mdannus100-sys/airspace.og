"use client";

import { Download, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Field, FormError } from "@/components/account/auth-form";
import { RequireSignIn } from "@/components/booking/booking-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";

function Profile() {
  const { user, setSession, refresh } = useSession();
  const router = useRouter();
  const [name, setName] = useState(user?.fullName ?? "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [delPassword, setDelPassword] = useState("");
  const [delError, setDelError] = useState<string | null>(null);

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.updateProfile(name);
      await refresh();
      toast.success("Profile updated");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.fieldErrors[0]?.message ?? err.message : "Could not save.");
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    try {
      setSession(await api.changePassword(current, next));
      setCurrent("");
      setNext("");
      toast.success("Password changed. Other devices have been signed out.");
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : "Could not change password.");
    }
  }

  async function exportData() {
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "airspace-og-my-data.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Export failed.");
    }
  }

  async function deleteAccount() {
    setDelError(null);
    try {
      await api.deleteAccount(delPassword);
      await refresh();
      toast.success("Your account and personal data have been deleted.");
      router.push("/");
    } catch (err) {
      setDelError(err instanceof ApiError ? err.message : "Could not delete the account.");
    }
  }

  if (!user) return null;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Account</p>
          <h1 className="text-5xl">{user.fullName}</h1>
          <p className="text-sm text-mist">{user.email}</p>
        </div>
        <Button asChild variant="outline">
          <Link href="/account/bookings">My trips</Link>
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <form onSubmit={saveName} className="space-y-4 rounded-2xl border border-white/10 bg-deep p-6" aria-labelledby="profile-title">
          <h2 id="profile-title" className="text-2xl">
            Profile
          </h2>
          <Field label="Full name" value={name} onChange={setName} autoComplete="name" maxLength={100} />
          <Button type="submit">Save</Button>
        </form>

        <form onSubmit={changePassword} className="space-y-4 rounded-2xl border border-white/10 bg-deep p-6" aria-labelledby="pw-title">
          <h2 id="pw-title" className="text-2xl">
            Password
          </h2>
          <Field label="Current password" type="password" value={current} onChange={setCurrent} autoComplete="current-password" maxLength={128} />
          <Field label="New password" type="password" value={next} onChange={setNext} autoComplete="new-password" maxLength={128} hint="At least 12 characters. Changing it signs out every other session." />
          <FormError message={pwError} />
          <Button type="submit">Change password</Button>
        </form>
      </div>

      <section className="space-y-4 rounded-2xl border border-white/10 bg-deep p-6" aria-labelledby="data-title">
        <h2 id="data-title" className="text-2xl">
          Your data
        </h2>
        <p className="max-w-2xl text-sm text-mist">
          We hold your name, e-mail address, a hashed password and your demo bookings. Download a copy at any time, or permanently delete your
          account. See the <Link href="/privacy" className="text-gold underline underline-offset-2">privacy notice</Link> for retention periods.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={exportData}>
            <Download aria-hidden /> Download my data
          </Button>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="destructive">
                <Trash2 aria-hidden /> Delete account
              </Button>
            </DialogTrigger>
            <DialogContent className="border-white/10 bg-deep">
              <DialogHeader>
                <DialogTitle className="font-display text-2xl">Delete your account?</DialogTitle>
                <DialogDescription>
                  This permanently deletes your profile, sessions and bookings. Active demo bookings are cancelled first and their seats released. This cannot be undone.
                </DialogDescription>
              </DialogHeader>
              <Field label="Confirm with your password" type="password" value={delPassword} onChange={setDelPassword} autoComplete="current-password" maxLength={128} />
              <FormError message={delError} />
              <DialogFooter>
                <Button variant="destructive" onClick={deleteAccount} disabled={!delPassword}>
                  Permanently delete
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </section>
    </div>
  );
}

export default function AccountPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <RequireSignIn reason="Sign in to manage your profile and data.">
        <Profile />
      </RequireSignIn>
    </div>
  );
}
