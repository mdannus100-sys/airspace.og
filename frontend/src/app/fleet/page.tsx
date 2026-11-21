import type { Metadata } from "next";

import { FleetGrid } from "@/components/fleet/fleet-grid";

export const metadata: Metadata = { title: "Fleet" };

export default function FleetPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
      <p className="eyebrow mb-3">Our fleet</p>
      <h1 className="mb-3 text-5xl">Step aboard any aircraft.</h1>
      <p className="mb-10 max-w-2xl text-mist">
        Each aircraft has its own representative cabin configuration. Models are illustrative procedural renderings built from each type&apos;s
        published dimensions — not photographic replicas.
      </p>
      <FleetGrid />
    </div>
  );
}
