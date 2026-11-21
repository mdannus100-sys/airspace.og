import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-24 text-center">
      <p className="eyebrow">404</p>
      <h1 className="text-5xl">Off the flight plan</h1>
      <p className="text-mist">That page doesn&apos;t exist on our network.</p>
      <Button asChild>
        <Link href="/">Return home</Link>
      </Button>
    </div>
  );
}
