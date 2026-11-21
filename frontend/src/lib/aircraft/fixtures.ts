/**
 * Minimal Boeing 777-300ER fixture matching backend/app/aircraft.py, used by unit tests and as an
 * offline reference. Production code always uses the layout served by the API.
 */
import type { AircraftLayout, SeatLayout, SeatPosition } from "@/lib/types";

const sections = [
  { index: 0, cabin: "first", deck: "main", product: "first-suite", rows: [1, 2], groups: ["A", "EF", "K"], seatWidth: 1.15, aisleWidth: 0.55, pitch: 2.2, start: 8.4, len: 2.05 },
  { index: 1, cabin: "business", deck: "main", product: "business-suite", rows: [5, 6, 7, 8, 9, 10, 11, 12], groups: ["A", "DG", "K"], seatWidth: 1.05, aisleWidth: 0.72, pitch: 1.6, start: 15.4, len: 1.55 },
  { index: 2, cabin: "economy", deck: "main", product: "economy-seat", rows: Array.from({ length: 14 }, (_, i) => 20 + i), groups: ["ABC", "DEFG", "HJK"], seatWidth: 0.455, aisleWidth: 0.5, pitch: 0.8, start: 31.2, len: 0.72 },
  { index: 3, cabin: "economy", deck: "main", product: "economy-seat", rows: Array.from({ length: 17 }, (_, i) => 35 + i), groups: ["ABC", "DEFG", "HJK"], seatWidth: 0.455, aisleWidth: 0.5, pitch: 0.8, start: 44.6, len: 0.72 },
] as const;

function build() {
  const seats: SeatLayout[] = [];
  const outSections = sections.map((s) => {
    const total = s.groups.reduce((n, g) => n + g.length, 0) * s.seatWidth + (s.groups.length - 1) * s.aisleWidth;
    let cursor = -total / 2;
    const xs: { letter: string; x: number; gi: number; si: number }[] = [];
    const aisles: number[] = [];
    s.groups.forEach((g, gi) => {
      [...g].forEach((letter, si) => xs.push({ letter, x: +(cursor + s.seatWidth * (si + 0.5)).toFixed(3), gi, si }));
      cursor += g.length * s.seatWidth;
      if (gi < s.groups.length - 1) {
        aisles.push(+(cursor + s.aisleWidth / 2).toFixed(3));
        cursor += s.aisleWidth;
      }
    });
    s.rows.forEach((row, ri) => {
      for (const { letter, x, gi, si } of xs) {
        const last = s.groups.length - 1;
        const g = s.groups[gi];
        let position: SeatPosition = "middle";
        if ((gi === 0 && si === 0) || (gi === last && si === g.length - 1)) position = "window";
        else if ((si === 0 && gi > 0) || (si === g.length - 1 && gi < last)) position = "aisle";
        seats.push({ code: `${row}${letter}`, row, letter, cabin: s.cabin, deck: s.deck, section: s.index, x, station: +(s.start + ri * s.pitch).toFixed(3), position, features: ri === 0 ? ["bulkhead"] : [] });
      }
    });
    return {
      index: s.index, cabin: s.cabin, deck: s.deck, product: s.product, firstRow: s.rows[0], lastRow: s.rows[s.rows.length - 1],
      startStation: s.start, endStation: +(s.start + (s.rows.length - 1) * s.pitch + s.len).toFixed(3), aisles, seatWidth: s.seatWidth, pitch: s.pitch, groups: [...s.groups],
    };
  });
  return { seats, sections: outSections };
}

const built = build();

export const B77W_FIXTURE: AircraftLayout = {
  code: "B77W",
  name: "Boeing 777-300ER",
  manufacturer: "Boeing",
  tagline: "The long-haul flagship",
  description: "fixture",
  cabins: ["first", "business", "economy"],
  seatCounts: { first: 8, business: 32, economy: 310 },
  length: 73.9,
  wingspan: 64.8,
  height: 18.5,
  cruiseKmh: 905,
  rangeKm: 13650,
  engines: 2,
  highlights: [],
  fuselageWidth: 6.2,
  fuselageHeight: 6.2,
  floorOffset: 1.15,
  wingRootStation: 29.5,
  wingSweepDeg: 31.6,
  decks: [{ id: "main", floorY: 0, ceilingHeight: 2.45, cabinWidth: 5.87, startStation: 5, endStation: 61 }],
  doors: [5.4, 13.7, 29.4, 43.3, 59.6].map((station) => ({ deck: "main", station })),
  entryDoors: { main: 13.7 },
  stairsStation: null,
  products: {
    "first-suite": { id: "first-suite", name: "First Suite", seatLength: 2.05, features: ["privacy-door", "lie-flat", "recline"], amenities: [] },
    "business-suite": { id: "business-suite", name: "Business Suite", seatLength: 1.55, features: ["privacy-door", "lie-flat", "recline"], amenities: [] },
    "economy-seat": { id: "economy-seat", name: "Economy Seat", seatLength: 0.72, features: ["recline", "tray-table"], amenities: [] },
  },
  sections: built.sections,
  seats: built.seats,
};
