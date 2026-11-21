/**
 * Same-origin API client. Session cookies are HttpOnly and never touched here; the CSRF token is kept
 * in memory only (never localStorage) and mirrored into the X-CSRF-Token header on unsafe requests.
 */
import type {
  AircraftLayout,
  AircraftSummary,
  Airport,
  Booking,
  Cabin,
  SearchResult,
  SeatMap,
  SessionInfo,
  User,
} from "@/lib/types";

let csrfToken: string | null = null;
let bootstrapping: Promise<SessionInfo> | null = null;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fieldErrors: { field: string; message: string }[] = [],
  ) {
    super(message);
  }
}

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (body && typeof body === "object" && "csrfToken" in body) setCsrfToken(body.csrfToken as string);
  if (!res.ok) {
    const detail = typeof body?.detail === "string" ? body.detail : "Something went wrong. Please try again.";
    throw new ApiError(res.status, detail, Array.isArray(body?.errors) ? body.errors : []);
  }
  return body as T;
}

export async function fetchSession(): Promise<SessionInfo> {
  bootstrapping ??= fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" })
    .then((r) => parse<SessionInfo>(r))
    .finally(() => {
      bootstrapping = null;
    });
  return bootstrapping;
}

export async function apiGet<T>(path: string, params?: Record<string, string | number | undefined | null>, signal?: AbortSignal): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  const url = qs.size ? `${path}?${qs}` : path;
  const res = await fetch(url, { credentials: "same-origin", cache: "no-store", signal });
  return parse<T>(res);
}

export async function apiSend<T>(
  method: "POST" | "PATCH",
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  if (!csrfToken) await fetchSession();
  const send = () =>
    fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken ?? "", ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  let res = await send();
  if (res.status === 403) {
    // The token may be stale (e.g. session rotated in another tab): refresh once and retry.
    await fetchSession();
    res = await send();
  }
  return parse<T>(res);
}

export function newIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const api = {
  airports: (q: string, signal?: AbortSignal) => apiGet<Airport[]>("/api/airports", { q }, signal),
  aircraftList: () => apiGet<AircraftSummary[]>("/api/aircraft"),
  aircraft: (code: string) => apiGet<AircraftLayout>(`/api/aircraft/${encodeURIComponent(code)}`),
  search: (p: { origin: string; destination: string; date: string; passengers: number; cabin?: Cabin | null }) =>
    apiGet<SearchResult>("/api/flights/search", p),
  seatMap: (flightId: number, cabin?: Cabin) => apiGet<SeatMap>(`/api/flights/${flightId}/seatmap`, { cabin }),

  register: (email: string, password: string, fullName: string) =>
    apiSend<SessionInfo>("POST", "/api/auth/register", { email, password, fullName }),
  login: (email: string, password: string) => apiSend<SessionInfo>("POST", "/api/auth/login", { email, password }),
  logout: () => apiSend<SessionInfo>("POST", "/api/auth/logout"),
  requestReset: (email: string) => apiSend<{ detail: string }>("POST", "/api/auth/password-reset/request", { email }),
  confirmReset: (token: string, newPassword: string) =>
    apiSend<{ detail: string }>("POST", "/api/auth/password-reset/confirm", { token, newPassword }),

  updateProfile: (fullName: string) => apiSend<User>("PATCH", "/api/account", { fullName }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiSend<SessionInfo>("POST", "/api/account/password", { currentPassword, newPassword }),
  exportData: () => apiGet<unknown>("/api/account/data"),
  deleteAccount: (password: string) => apiSend<null>("POST", "/api/account/delete", { password, confirm: "DELETE" }),

  createBooking: (payload: unknown, idempotencyKey: string) =>
    apiSend<Booking>("POST", "/api/bookings", payload, { "Idempotency-Key": idempotencyKey }),
  bookings: () => apiGet<{ bookings: Booking[] }>("/api/bookings"),
  booking: (id: string) => apiGet<Booking>(`/api/bookings/${encodeURIComponent(id)}`),
  confirmBooking: (id: string, idempotencyKey: string) =>
    apiSend<Booking>("POST", `/api/bookings/${encodeURIComponent(id)}/confirm`, { acceptDemoTerms: true }, { "Idempotency-Key": idempotencyKey }),
  cancelBooking: (id: string) => apiSend<Booking>("POST", `/api/bookings/${encodeURIComponent(id)}/cancel`),
};
