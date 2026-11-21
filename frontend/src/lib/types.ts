// API types — mirror backend/app/schemas.py (camelCase aliases).

export type Cabin = "economy" | "business" | "first";
export type SeatPosition = "window" | "middle" | "aisle";

export interface Airport {
  iata: string;
  name: string;
  city: string;
  country: string;
  timezone: string;
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  createdAt: string;
}

export interface SessionInfo {
  authenticated: boolean;
  user: User | null;
  csrfToken: string;
}

export interface Deck {
  id: string;
  floorY: number;
  ceilingHeight: number;
  cabinWidth: number;
  startStation: number;
  endStation: number;
}

export interface Product {
  id: string;
  name: string;
  seatLength: number;
  features: string[];
  amenities: string[];
}

export interface Section {
  index: number;
  cabin: Cabin;
  deck: string;
  product: string;
  firstRow: number;
  lastRow: number;
  startStation: number;
  endStation: number;
  aisles: number[];
  seatWidth: number;
  pitch: number;
  groups: string[];
}

export interface SeatLayout {
  code: string;
  row: number;
  letter: string;
  cabin: Cabin;
  deck: string;
  section: number;
  x: number;
  station: number;
  position: SeatPosition;
  features: string[];
}

export interface Seat extends SeatLayout {
  status: "available" | "occupied";
  feeMinor: number;
}

export interface AircraftSummary {
  code: string;
  name: string;
  manufacturer: string;
  tagline: string;
  description: string;
  cabins: Cabin[];
  seatCounts: Record<string, number>;
  length: number;
  wingspan: number;
  height: number;
  cruiseKmh: number;
  rangeKm: number;
  engines: number;
  highlights: string[];
}

export interface AircraftDetail extends AircraftSummary {
  fuselageWidth: number;
  fuselageHeight: number;
  floorOffset: number;
  wingRootStation: number;
  wingSweepDeg: number;
  decks: Deck[];
  doors: { deck: string; station: number }[];
  entryDoors: Record<string, number>;
  stairsStation: number | null;
  products: Record<string, Product>;
  sections: Section[];
}

export interface AircraftLayout extends AircraftDetail {
  seats: SeatLayout[];
}

export interface Flight {
  id: number;
  flightNumber: string;
  origin: Airport;
  destination: Airport;
  departureAt: string;
  arrivalAt: string;
  departureLocal: string;
  arrivalLocal: string;
  durationMinutes: number;
  distanceKm: number;
  aircraftCode: string;
  aircraftName: string;
}

export interface CabinOffer {
  cabin: Cabin;
  fareMinor: number;
  taxesMinor: number;
  seatsAvailable: number;
  productName: string;
}

export interface FlightOffer extends Flight {
  cabins: CabinOffer[];
}

export interface SearchResult {
  origin: Airport;
  destination: Airport;
  date: string;
  passengers: number;
  cabin: Cabin | null;
  currency: string;
  offers: FlightOffer[];
}

export interface SeatMap {
  flight: Flight;
  aircraft: AircraftDetail;
  currency: string;
  seats: Seat[];
}

export interface PriceBreakdown {
  currency: string;
  segments: {
    direction: string;
    flightId: number;
    flightNumber: string;
    farePerPassengerMinor: number;
    taxesPerPassengerMinor: number;
    passengers: number;
    fareMinor: number;
    taxesMinor: number;
    seatFeesMinor: number;
    seats: { code: string; feeMinor: number }[];
  }[];
  fareTotalMinor: number;
  taxesTotalMinor: number;
  seatFeesTotalMinor: number;
  totalMinor: number;
}

export interface Booking {
  id: string;
  reference: string;
  status: "pending" | "confirmed" | "cancelled" | "expired";
  tripType: "oneway" | "return";
  cabin: Cabin;
  passengerCount: number;
  currency: string;
  totalMinor: number;
  priceBreakdown: PriceBreakdown;
  holdExpiresAt: string | null;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  canCancel: boolean;
  segments: {
    direction: "outbound" | "return";
    flight: Flight;
    seats: { passengerPosition: number; seatCode: string; feeMinor: number }[];
  }[];
  passengers: { position: number; firstName: string; lastName: string }[];
}

export const CABIN_LABEL: Record<Cabin, string> = {
  first: "First",
  business: "Business",
  economy: "Economy",
};

export const CABIN_ORDER: Cabin[] = ["first", "business", "economy"];
