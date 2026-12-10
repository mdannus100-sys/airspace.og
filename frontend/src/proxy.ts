import { NextResponse, type NextRequest } from "next/server";

/**
 * Per-request nonce Content-Security-Policy (Next.js 16 "proxy", formerly middleware).
 * - Scripts: only nonce-bearing scripts (and what they load, via 'strict-dynamic').
 * - Styles: nonce for <style> elements; inline style *attributes* are allowed because React,
 *   React Three Fiber and Drei position overlays with them (no script execution is possible there).
 * - Everything (API, 3D assets, fonts) is same-origin; no third-party hosts are allowed.
 */
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) return proxyApi(request);

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    isDev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

/**
 * /api/* is rewritten to FastAPI (next.config.ts). When API_PROXY_SECRET is set (production), the
 * API only accepts requests carrying it, and trusts the client IP reported here for rate limiting.
 * Any client-supplied copies of these headers are always replaced.
 */
function proxyApi(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-aso-proxy-secret");
  requestHeaders.delete("x-aso-client-ip");
  const secret = process.env.API_PROXY_SECRET;
  if (secret) {
    requestHeaders.set("x-aso-proxy-secret", secret);
    const ip = clientIp(request.headers);
    if (ip) requestHeaders.set("x-aso-client-ip", ip);
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
}

/**
 * The right-most X-Forwarded-For hop is the address the hosting load balancer saw; anything to its
 * left was supplied by the client and cannot be trusted.
 */
function clientIp(headers: Headers): string | undefined {
  const hops = headers.get("x-forwarded-for")?.split(",").map((h) => h.trim()).filter(Boolean);
  return (hops?.at(-1) ?? headers.get("x-real-ip") ?? undefined)?.slice(0, 64);
}

export const config = {
  matcher: [
    "/api/:path*",
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|models|textures).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
