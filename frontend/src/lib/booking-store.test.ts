import { beforeEach, describe, expect, it } from "vitest";

import { draftComplete, estimatedTotal, useBookingDraft } from "./booking-store";
import { safeNext } from "./format";
import type { FlightOffer } from "./types";

const offer = (id: number, fare: number): FlightOffer =>
  ({
    id,
    flightNumber: `AO${id}`,
    origin: { iata: "LHR", city: "London", name: "", country: "", timezone: "" },
    destination: { iata: "JFK", city: "New York", name: "", country: "", timezone: "" },
    departureAt: "",
    arrivalAt: "",
    departureLocal: "2026-12-01T08:20",
    arrivalLocal: "2026-12-01T10:40",
    durationMinutes: 440,
    distanceKm: 5555,
    aircraftCode: "B77W",
    aircraftName: "Boeing 777-300ER",
    cabins: [{ cabin: "economy", fareMinor: fare, taxesMinor: 9250, seatsAvailable: 100, productName: "Economy Seat" }],
  }) as FlightOffer;

describe("booking draft", () => {
  beforeEach(() => {
    sessionStorage.clear();
    const s = useBookingDraft.getState();
    s.start({ tripType: "oneway", cabin: "economy", passengers: 2 });
    useBookingDraft.getState().selectFlight("outbound", offer(1, 40000), "economy");
  });

  it("assigns seats to passengers in order and replaces the active passenger's seat when full", () => {
    const s = useBookingDraft.getState;
    s().assignSeat("outbound", "30A", 2500);
    s().assignSeat("outbound", "30B", 1200);
    expect(s().seats.outbound).toEqual(["30A", "30B"]);
    s().setActivePassenger(0);
    s().assignSeat("outbound", "31C", 2200);
    expect(s().seats.outbound).toEqual(["31C", "30B"]);
  });

  it("ignores duplicates and frees seats on removal", () => {
    const s = useBookingDraft.getState;
    s().assignSeat("outbound", "30A", 2500);
    s().assignSeat("outbound", "30A", 2500);
    expect(s().seats.outbound).toEqual(["30A", null]);
    s().removeSeat("outbound", "30A");
    expect(s().seats.outbound).toEqual([null, null]);
  });

  it("is complete only when every traveller has a seat, and estimates fares + taxes + seat fees", () => {
    const s = useBookingDraft.getState;
    expect(draftComplete(s())).toBe(false);
    s().assignSeat("outbound", "30A", 2500);
    s().assignSeat("outbound", "30B", 1200);
    expect(draftComplete(s())).toBe(true);
    expect(estimatedTotal(s())).toBe(2 * (40000 + 9250) + 2500 + 1200);
  });

  it("changing the flight clears seats chosen for the old aircraft", () => {
    const s = useBookingDraft.getState;
    s().assignSeat("outbound", "30A", 2500);
    s().selectFlight("outbound", offer(2, 41000), "economy");
    expect(s().seats.outbound).toEqual([null, null]);
  });
});

describe("safeNext", () => {
  it("allows same-site paths only", () => {
    expect(safeNext("/book/passengers")).toBe("/book/passengers");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("/\\evil.example")).toBe("/");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext(null, "/account")).toBe("/account");
  });
});
