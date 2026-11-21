"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { Cabin, FlightOffer } from "@/lib/types";

export type Direction = "outbound" | "return";

export interface SelectedFlight {
  id: number;
  flightNumber: string;
  originIata: string;
  originCity: string;
  destinationIata: string;
  destinationCity: string;
  departureLocal: string;
  arrivalLocal: string;
  durationMinutes: number;
  aircraftCode: string;
  aircraftName: string;
  fareMinor: number;
  taxesMinor: number;
}

export interface PassengerName {
  firstName: string;
  lastName: string;
}

interface DraftState {
  tripType: "oneway" | "return";
  cabin: Cabin;
  passengers: number;
  outbound: SelectedFlight | null;
  inbound: SelectedFlight | null;
  /** seats[direction][passengerIndex] — null until chosen */
  seats: Record<Direction, (string | null)[]>;
  seatFees: Record<Direction, Record<string, number>>;
  activePassenger: number;
  names: PassengerName[];
  pendingBookingId: string | null;
  lastSubmit: { hash: string; key: string } | null;

  start: (p: { tripType: "oneway" | "return"; cabin: Cabin; passengers: number }) => void;
  selectFlight: (direction: Direction, offer: FlightOffer, cabin: Cabin) => void;
  assignSeat: (direction: Direction, code: string, feeMinor: number) => void;
  removeSeat: (direction: Direction, code: string) => void;
  setActivePassenger: (index: number) => void;
  setNames: (names: PassengerName[]) => void;
  setPending: (id: string | null) => void;
  setLastSubmit: (v: { hash: string; key: string } | null) => void;
  reset: () => void;
}

const empty = (n: number) => Array.from({ length: n }, () => null as string | null);

const initial = {
  tripType: "oneway" as const,
  cabin: "economy" as Cabin,
  passengers: 1,
  outbound: null,
  inbound: null,
  seats: { outbound: [null], return: [null] } as Record<Direction, (string | null)[]>,
  seatFees: { outbound: {}, return: {} } as Record<Direction, Record<string, number>>,
  activePassenger: 0,
  names: [] as PassengerName[],
  pendingBookingId: null,
  lastSubmit: null,
};

export function toSelectedFlight(offer: FlightOffer, cabin: Cabin): SelectedFlight {
  const fare = offer.cabins.find((c) => c.cabin === cabin);
  return {
    id: offer.id,
    flightNumber: offer.flightNumber,
    originIata: offer.origin.iata,
    originCity: offer.origin.city,
    destinationIata: offer.destination.iata,
    destinationCity: offer.destination.city,
    departureLocal: offer.departureLocal,
    arrivalLocal: offer.arrivalLocal,
    durationMinutes: offer.durationMinutes,
    aircraftCode: offer.aircraftCode,
    aircraftName: offer.aircraftName,
    fareMinor: fare?.fareMinor ?? 0,
    taxesMinor: fare?.taxesMinor ?? 0,
  };
}

export const useBookingDraft = create<DraftState>()(
  persist(
    (set) => ({
      ...initial,
      start: ({ tripType, cabin, passengers }) =>
        set({
          ...initial,
          tripType,
          cabin,
          passengers,
          seats: { outbound: empty(passengers), return: empty(passengers) },
        }),
      selectFlight: (direction, offer, cabin) =>
        set((s) => ({
          [direction === "outbound" ? "outbound" : "inbound"]: toSelectedFlight(offer, cabin),
          seats: { ...s.seats, [direction]: empty(s.passengers) },
          seatFees: { ...s.seatFees, [direction]: {} },
          pendingBookingId: null,
        })),
      assignSeat: (direction, code, feeMinor) =>
        set((s) => {
          const seats = [...s.seats[direction]];
          if (seats.includes(code)) return s;
          let slot = seats.indexOf(null);
          if (slot === -1) slot = Math.min(s.activePassenger, seats.length - 1);
          seats[slot] = code;
          const next = seats.indexOf(null);
          return {
            seats: { ...s.seats, [direction]: seats },
            seatFees: { ...s.seatFees, [direction]: { ...s.seatFees[direction], [code]: feeMinor } },
            activePassenger: next === -1 ? slot : next,
            pendingBookingId: null,
          };
        }),
      removeSeat: (direction, code) =>
        set((s) => {
          const seats = s.seats[direction].map((c) => (c === code ? null : c));
          return { seats: { ...s.seats, [direction]: seats }, activePassenger: Math.max(0, seats.indexOf(null)), pendingBookingId: null };
        }),
      setActivePassenger: (index) => set({ activePassenger: index }),
      setNames: (names) => set({ names }),
      setPending: (id) => set({ pendingBookingId: id }),
      setLastSubmit: (v) => set({ lastSubmit: v }),
      reset: () => set({ ...initial }),
    }),
    {
      name: "aso-booking-draft",
      // Session storage: selections only (no credentials or payment data), cleared when the tab closes.
      storage: createJSONStorage(() => sessionStorage),
      version: 1,
    },
  ),
);

export function draftComplete(s: Pick<DraftState, "tripType" | "outbound" | "inbound" | "seats" | "passengers">): boolean {
  const legs: Direction[] = s.tripType === "return" ? ["outbound", "return"] : ["outbound"];
  if (!s.outbound || (s.tripType === "return" && !s.inbound)) return false;
  return legs.every((d) => s.seats[d].length === s.passengers && s.seats[d].every(Boolean));
}

export function estimatedTotal(s: Pick<DraftState, "tripType" | "outbound" | "inbound" | "seats" | "seatFees" | "passengers">): number {
  const flights = [s.outbound, s.tripType === "return" ? s.inbound : null].filter(Boolean) as SelectedFlight[];
  const fares = flights.reduce((sum, f) => sum + (f.fareMinor + f.taxesMinor) * s.passengers, 0);
  const legs: Direction[] = s.tripType === "return" ? ["outbound", "return"] : ["outbound"];
  const fees = legs.reduce((sum, d) => sum + s.seats[d].reduce((n, c) => n + (c ? s.seatFees[d][c] ?? 0 : 0), 0), 0);
  return fares + fees;
}
