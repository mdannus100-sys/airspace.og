import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Manrope } from "next/font/google";
import { headers } from "next/headers";

import { DemoBanner, SiteFooter, SiteHeader } from "@/components/site/chrome";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SessionProvider } from "@/lib/session";

import "./globals.css";

const display = Cormorant_Garamond({ variable: "--font-display", subsets: ["latin"], weight: ["400", "500", "600"], display: "swap" });
const sans = Manrope({ variable: "--font-sans", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "airspace.og — Demo Experience", template: "%s · airspace.og" },
  description:
    "A cinematic 3D flight-booking demonstration. Explore aircraft cabins, preview seats in 360° and complete a simulated booking. No real tickets are issued.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#101820", colorScheme: "dark" };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Reading request headers opts every route into dynamic rendering, which the per-request CSP nonce needs.
  await headers();
  return (
    <html lang="en-GB" className={`${display.variable} ${sans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-midnight text-ivory">
        <a href="#main" className="sr-only z-[60] rounded bg-gold px-3 py-2 text-midnight focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
          Skip to content
        </a>
        <SessionProvider>
          <TooltipProvider delayDuration={200}>
            <DemoBanner />
            <SiteHeader />
            <main id="main" className="flex-1">
              {children}
            </main>
            <SiteFooter />
            <Toaster position="top-center" richColors />
          </TooltipProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
