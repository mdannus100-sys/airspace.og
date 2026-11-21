import { ArrowRight, Armchair, Bed, Sparkles } from "lucide-react";
import Link from "next/link";

import { HeroShowcase } from "@/components/experience/hero-showcase";
import { FleetGrid } from "@/components/fleet/fleet-grid";
import { FlightSearchForm } from "@/components/search/flight-search-form";
import { Button } from "@/components/ui/button";

const CABINS = [
  {
    icon: Bed,
    name: "First",
    body: "Fully enclosed suites with sliding doors, a 2-metre bed and dining on demand. Preview yours in 360° before you choose it.",
  },
  {
    icon: Sparkles,
    name: "Business",
    body: "Every seat has direct aisle access and converts into a lie-flat bed. Watch it recline, then open the privacy door.",
  },
  {
    icon: Armchair,
    name: "Economy",
    body: "Thoughtful 3-4-3 and 3-3-3 cabins with adjustable headrests and HD screens. Compare window, aisle and extra legroom in seconds.",
  },
];

export default function HomePage() {
  return (
    <>
      <section className="relative isolate overflow-hidden" aria-labelledby="hero-title">
        <HeroShowcase />
        <div className="relative mx-auto flex min-h-[78vh] max-w-7xl flex-col justify-end gap-10 px-4 pt-24 pb-12 sm:px-6">
          <div className="max-w-2xl space-y-5">
            <p className="eyebrow">A cinematic flight-booking demonstration</p>
            <h1 id="hero-title" className="text-5xl leading-[1.05] font-medium text-balance sm:text-7xl">
              Choose your seat <em className="text-gold">from the inside.</em>
            </h1>
            <p className="max-w-xl text-lg text-mist">
              Fly into the cabin, sit in the seat, look out of the window — then book it. Four aircraft, three cabins, every seat in 3D.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild size="lg" className="h-11 rounded-full px-5">
                <Link href="/fleet/B77W">
                  Explore the 777 <ArrowRight aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-11 rounded-full border-white/20 px-5">
                <Link href="/fleet">Meet the fleet</Link>
              </Button>
            </div>
          </div>
          <FlightSearchForm />
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6" aria-labelledby="cabins-title">
        <div className="mb-10 max-w-2xl space-y-3">
          <p className="eyebrow">Three cabins</p>
          <h2 id="cabins-title" className="text-4xl sm:text-5xl">
            Every seat, previewed before you pay.
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {CABINS.map(({ icon: Icon, name, body }) => (
            <article key={name} className="group rounded-2xl border border-white/10 bg-deep p-6 transition hover:border-gold/40">
              <Icon className="mb-6 size-7 text-gold" aria-hidden />
              <h3 className="mb-2 text-3xl">{name}</h3>
              <p className="text-sm leading-relaxed text-mist">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-white/5 bg-deep/60" aria-labelledby="fleet-title">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-3">
              <p className="eyebrow">The fleet</p>
              <h2 id="fleet-title" className="text-4xl sm:text-5xl">
                Four aircraft, each with its own character.
              </h2>
            </div>
            <Link href="/fleet" className="text-sm text-gold hover:text-gold-soft">
              View all aircraft →
            </Link>
          </div>
          <FleetGrid />
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-4 py-20 text-center sm:px-6" aria-labelledby="how-title">
        <p className="eyebrow mb-3">How it works</p>
        <h2 id="how-title" className="mb-8 text-4xl">
          You choose where. We direct the camera.
        </h2>
        <ol className="grid gap-6 text-left sm:grid-cols-3">
          {[
            ["Search", "Pick a route and dates across our fictional network of real airports."],
            ["Explore", "Glide into the cabin, select seats in 3D or on the accessible 2D map."],
            ["Book", "Review a server-calculated price and complete a simulated checkout. No payment details, ever."],
          ].map(([t, b], i) => (
            <li key={t} className="rounded-2xl border border-white/10 p-5">
              <span className="font-display text-4xl text-gold">0{i + 1}</span>
              <h3 className="mt-2 text-2xl">{t}</h3>
              <p className="mt-1 text-sm text-mist">{b}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
