"use client";

import { LogOut, Menu, Plane, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

export const DEMO_NOTICE = "Demo Experience — No Real Tickets Issued.";

export function DemoBanner() {
  return (
    <div
      role="note"
      aria-label="Demonstration notice"
      className="relative z-50 bg-gold px-4 py-1.5 text-center text-[0.72rem] font-semibold tracking-[0.18em] text-midnight uppercase"
    >
      {DEMO_NOTICE} <span className="hidden font-medium tracking-normal normal-case sm:inline">All flights, prices and bookings are fictional.</span>
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <Link href="/" className={cn("group inline-flex items-baseline gap-1.5", className)} aria-label="airspace.og home">
      <span className="font-display text-2xl tracking-wide text-ivory">airspace</span>
      <span className="font-display text-2xl text-gold transition-colors group-hover:text-gold-soft">.og</span>
    </Link>
  );
}

const NAV = [
  { href: "/", label: "Book" },
  { href: "/fleet", label: "Fleet" },
  { href: "/account/bookings", label: "My trips" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, setSession } = useSession();
  const [open, setOpen] = useState(false);

  async function signOut() {
    try {
      setSession(await api.logout());
      toast.success("Signed out");
      router.push("/");
    } catch {
      toast.error("Could not sign out. Please try again.");
    }
  }

  const links = NAV.map((item) => {
    const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setOpen(false)}
        aria-current={active ? "page" : undefined}
        className={cn(
          "rounded-md px-3 py-2 text-sm tracking-wide text-mist transition-colors hover:text-ivory",
          active && "text-ivory",
        )}
      >
        {item.label}
      </Link>
    );
  });

  return (
    <header className="sticky top-0 z-40 border-b border-white/5 bg-midnight/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {links}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          {loading ? null : user ? (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/account">
                  <UserRound aria-hidden /> {user.fullName.split(" ")[0]}
                </Link>
              </Button>
              <Button variant="ghost" size="sm" onClick={signOut} aria-label="Sign out">
                <LogOut aria-hidden />
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/account/login">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/account/register">Join</Link>
              </Button>
            </>
          )}
        </div>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu">
              <Menu aria-hidden />
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-72 border-white/10 bg-deep">
            <SheetHeader>
              <SheetTitle className="font-display text-xl">Menu</SheetTitle>
            </SheetHeader>
            <nav aria-label="Mobile" className="flex flex-col gap-1 px-4">
              {links}
              <div className="gold-rule my-3" />
              {user ? (
                <>
                  <Link href="/account" onClick={() => setOpen(false)} className="px-3 py-2 text-sm">
                    Account
                  </Link>
                  <button onClick={signOut} className="px-3 py-2 text-left text-sm text-mist">
                    Sign out
                  </button>
                </>
              ) : (
                <>
                  <Link href="/account/login" onClick={() => setOpen(false)} className="px-3 py-2 text-sm">
                    Sign in
                  </Link>
                  <Link href="/account/register" onClick={() => setOpen(false)} className="px-3 py-2 text-sm text-gold">
                    Create account
                  </Link>
                </>
              )}
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-white/5 bg-midnight">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-3">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-xs text-sm text-mist">
            A cinematic flight-booking demonstration. Explore aircraft, choose a seat, and complete a simulated booking.
          </p>
        </div>
        <div className="space-y-2 text-sm text-mist">
          <p className="eyebrow">Demonstration only</p>
          <p>No real airline inventory, tickets or payments. Airports are real; every flight, fare and booking is fictional.</p>
          <p className="flex items-center gap-2">
            <Plane className="size-4 text-gold" aria-hidden /> Aircraft models are illustrative procedural renderings.
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-col gap-2 text-sm">
          <Link href="/privacy" className="text-mist hover:text-ivory">
            Privacy notice
          </Link>
          <Link href="/fleet" className="text-mist hover:text-ivory">
            Our fleet
          </Link>
          <Link href="/account" className="text-mist hover:text-ivory">
            Account &amp; data
          </Link>
        </nav>
      </div>
      <div className="border-t border-white/5 py-4 text-center text-xs text-mist">{DEMO_NOTICE}</div>
    </footer>
  );
}
