"""Aircraft specifications and seat-layout geometry.

This module is the single source of truth for every aircraft's cabin configuration. The backend uses
it for inventory, pricing and validation; the frontend receives the computed geometry over the API
and builds the 3D cabin and 2D seat map from exactly the same data.

Coordinates: ``station`` is metres aft of the nose tip; ``x`` is metres from the centreline with
negative values on the left (port, seat "A") side when facing forward; deck ``floor_y`` is metres above
the main-deck floor. The layouts are representative of each type, not any real airline's configuration.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache

CABINS = ("first", "business", "economy")


@dataclass(frozen=True)
class Deck:
    id: str
    floor_y: float
    ceiling_height: float
    cabin_width: float
    start_station: float
    end_station: float


@dataclass(frozen=True)
class Product:
    id: str
    name: str
    seat_length: float
    features: tuple[str, ...]
    amenities: tuple[str, ...]


@dataclass(frozen=True)
class CabinSection:
    cabin: str
    deck: str
    rows: tuple[int, ...]
    groups: tuple[str, ...]
    seat_width: float
    aisle_width: float
    pitch: float
    start_station: float
    product: str
    extra_legroom_rows: tuple[int, ...] = ()


@dataclass(frozen=True)
class AircraftSpec:
    code: str
    name: str
    manufacturer: str
    tagline: str
    description: str
    length: float
    wingspan: float
    height: float
    fuselage_width: float
    fuselage_height: float
    floor_offset: float  # fuselage centreline height above the main-deck floor
    engines: int
    wing_root_station: float
    wing_sweep_deg: float
    cruise_kmh: int
    range_km: int
    decks: tuple[Deck, ...]
    sections: tuple[CabinSection, ...]
    doors: tuple[tuple[str, float], ...]
    entry_doors: dict[str, float]
    stairs_station: float | None = None
    highlights: tuple[str, ...] = field(default_factory=tuple)


def _rows(first: int, last: int, skip: tuple[int, ...] = (13,)) -> tuple[int, ...]:
    return tuple(r for r in range(first, last + 1) if r not in skip)


PRODUCTS: dict[str, Product] = {
    "first-suite": Product(
        id="first-suite",
        name="First Suite",
        seat_length=2.05,
        features=("privacy-door", "lie-flat", "recline", "mood-lighting"),
        amenities=(
            "Fully enclosed suite with sliding privacy door",
            '32" 4K entertainment screen',
            "2.05 m fully flat bed",
            "Personal wardrobe and vanity",
            "Dine-on-demand menu",
        ),
    ),
    "business-suite": Product(
        id="business-suite",
        name="Business Suite",
        seat_length=1.55,
        features=("privacy-door", "lie-flat", "recline", "mood-lighting"),
        amenities=(
            "Direct aisle access with privacy door",
            '24" HD entertainment screen',
            "1.95 m fully flat bed",
            "Wireless charging and storage",
        ),
    ),
    "business-pod": Product(
        id="business-pod",
        name="Business Pod",
        seat_length=1.5,
        features=("lie-flat", "recline", "mood-lighting"),
        amenities=(
            "Direct aisle access",
            '18" HD entertainment screen',
            "1.90 m fully flat bed",
            "Noise-cancelling headphones",
        ),
    ),
    "economy-seat": Product(
        id="economy-seat",
        name="Economy Seat",
        seat_length=0.72,
        features=("recline", "tray-table"),
        amenities=(
            '13" HD touchscreen',
            "USB-C power",
            "6-way adjustable headrest",
            "Seatback tray table",
        ),
    ),
}

ECON_10 = ("ABC", "DEFG", "HJK")
ECON_9 = ("ABC", "DEF", "HJK")
PREMIUM_4 = ("A", "DG", "K")
FIRST_4 = ("A", "EF", "K")

AIRCRAFT: dict[str, AircraftSpec] = {
    "B77W": AircraftSpec(
        code="B77W",
        name="Boeing 777-300ER",
        manufacturer="Boeing",
        tagline="The long-haul flagship",
        description=(
            "Our three-cabin flagship for the busiest long-haul routes, with enclosed First suites, "
            "Business suites with privacy doors and a spacious 3-4-3 Economy cabin."
        ),
        length=73.9,
        wingspan=64.8,
        height=18.5,
        fuselage_width=6.2,
        fuselage_height=6.2,
        floor_offset=1.15,
        engines=2,
        wing_root_station=29.5,
        wing_sweep_deg=31.6,
        cruise_kmh=905,
        range_km=13650,
        decks=(Deck("main", 0.0, 2.45, 5.87, 5.0, 61.0),),
        sections=(
            CabinSection("first", "main", _rows(1, 2), FIRST_4, 1.15, 0.55, 2.2, 8.4, "first-suite"),
            CabinSection("business", "main", _rows(5, 12), PREMIUM_4, 1.05, 0.72, 1.6, 15.4, "business-suite"),
            CabinSection("economy", "main", _rows(20, 33), ECON_10, 0.455, 0.5, 0.8, 31.2, "economy-seat", (20,)),
            CabinSection("economy", "main", _rows(35, 51), ECON_10, 0.455, 0.5, 0.8, 44.6, "economy-seat", (35,)),
        ),
        doors=(("main", 5.4), ("main", 13.7), ("main", 29.4), ("main", 43.3), ("main", 59.6)),
        entry_doors={"main": 13.7},
        highlights=("8 First suites", "32 Business suites", "310 Economy seats", "Range 13,650 km"),
    ),
    "A359": AircraftSpec(
        code="A359",
        name="Airbus A350-900",
        manufacturer="Airbus",
        tagline="Quiet, efficient, beautifully lit",
        description=(
            "A next-generation twin with a whisper-quiet cabin, full-spectrum mood lighting, lie-flat "
            "Business suites and a 3-3-3 Economy cabin with generous seat width."
        ),
        length=66.8,
        wingspan=64.75,
        height=17.05,
        fuselage_width=5.96,
        fuselage_height=6.09,
        floor_offset=1.1,
        engines=2,
        wing_root_station=27.0,
        wing_sweep_deg=31.9,
        cruise_kmh=903,
        range_km=15000,
        decks=(Deck("main", 0.0, 2.45, 5.61, 4.0, 56.0),),
        sections=(
            CabinSection("business", "main", _rows(1, 11), PREMIUM_4, 1.0, 0.7, 1.5, 7.2, "business-suite"),
            CabinSection("economy", "main", _rows(20, 30), ECON_9, 0.46, 0.5, 0.81, 26.8, "economy-seat", (20,)),
            CabinSection("economy", "main", _rows(31, 47), ECON_9, 0.46, 0.5, 0.81, 37.6, "economy-seat", (31,)),
        ),
        doors=(("main", 4.6), ("main", 24.8), ("main", 36.3), ("main", 53.8)),
        entry_doors={"main": 4.6},
        highlights=("40 Business suites", "252 Economy seats", "Range 15,000 km", "Full-spectrum LED lighting"),
    ),
    "A388": AircraftSpec(
        code="A388",
        name="Airbus A380-800",
        manufacturer="Airbus",
        tagline="Two decks of calm",
        description=(
            "The double-deck icon. First and Business occupy the entire upper deck; the main deck "
            "offers a wide 3-4-3 Economy cabin with exceptional ceiling height."
        ),
        length=72.7,
        wingspan=79.75,
        height=24.1,
        fuselage_width=7.14,
        fuselage_height=8.41,
        floor_offset=2.55,
        engines=4,
        wing_root_station=28.0,
        wing_sweep_deg=33.5,
        cruise_kmh=903,
        range_km=14800,
        decks=(
            Deck("main", 0.0, 2.55, 6.54, 5.0, 62.0),
            Deck("upper", 2.95, 2.3, 5.8, 5.4, 52.0),
        ),
        sections=(
            CabinSection("first", "upper", _rows(1, 4), FIRST_4, 1.1, 0.6, 2.2, 9.0, "first-suite"),
            CabinSection("business", "upper", _rows(6, 17), PREMIUM_4, 1.0, 0.66, 1.55, 19.6, "business-pod"),
            CabinSection("economy", "main", _rows(43, 62), ECON_10, 0.47, 0.52, 0.8, 12.0, "economy-seat", (43,)),
            CabinSection("economy", "main", _rows(63, 84), ECON_10, 0.47, 0.52, 0.8, 31.2, "economy-seat", (63,)),
        ),
        doors=(("main", 6.2), ("main", 29.6), ("main", 50.4), ("upper", 18.4), ("upper", 40.0)),
        entry_doors={"main": 6.2, "upper": 18.4},
        stairs_station=5.7,  # forward staircase: main deck at 5.7 m rising to the upper deck at ~7.3 m
        highlights=("16 First suites", "48 Business pods", "420 Economy seats", "Upper-deck premium cabins"),
    ),
    "B789": AircraftSpec(
        code="B789",
        name="Boeing 787-9",
        manufacturer="Boeing",
        tagline="Larger windows, fresher air",
        description=(
            "Composite construction allows a lower cabin altitude, higher humidity and the largest "
            "dimmable windows in the fleet. Two cabins: Business and 3-3-3 Economy."
        ),
        length=62.8,
        wingspan=60.1,
        height=17.0,
        fuselage_width=5.77,
        fuselage_height=5.97,
        floor_offset=1.05,
        engines=2,
        wing_root_station=25.0,
        wing_sweep_deg=32.2,
        cruise_kmh=903,
        range_km=14010,
        decks=(Deck("main", 0.0, 2.4, 5.49, 4.0, 50.0),),
        sections=(
            CabinSection("business", "main", _rows(1, 8), PREMIUM_4, 0.98, 0.68, 1.5, 7.0, "business-pod"),
            CabinSection("economy", "main", _rows(20, 29), ECON_9, 0.44, 0.48, 0.8, 21.8, "economy-seat", (20,)),
            CabinSection("economy", "main", _rows(30, 44), ECON_9, 0.44, 0.48, 0.8, 32.6, "economy-seat", (30,)),
        ),
        doors=(("main", 4.6), ("main", 19.9), ("main", 31.2), ("main", 46.8)),
        entry_doors={"main": 4.6},
        highlights=("32 Business pods", "225 Economy seats", "Range 14,010 km", "Electrochromic windows"),
    ),
}


@dataclass(frozen=True)
class SeatGeometry:
    code: str
    row: int
    letter: str
    cabin: str
    deck: str
    section: int
    x: float
    station: float
    position: str  # window | middle | aisle
    features: tuple[str, ...]


@dataclass(frozen=True)
class SectionGeometry:
    index: int
    cabin: str
    deck: str
    product: str
    first_row: int
    last_row: int
    start_station: float
    end_station: float
    aisles: tuple[float, ...]
    seat_width: float
    pitch: float
    groups: tuple[str, ...]


@dataclass(frozen=True)
class AircraftLayout:
    spec: AircraftSpec
    seats: tuple[SeatGeometry, ...]
    sections: tuple[SectionGeometry, ...]
    seats_by_code: dict[str, SeatGeometry]

    def cabins(self) -> list[str]:
        present = {s.cabin for s in self.sections}
        return [c for c in CABINS if c in present]

    def seat_count(self, cabin: str) -> int:
        return sum(1 for s in self.seats if s.cabin == cabin)


def _classify(group_index: int, seat_index: int, groups: tuple[str, ...]) -> str:
    group = groups[group_index]
    is_left_wall = group_index == 0 and seat_index == 0
    is_right_wall = group_index == len(groups) - 1 and seat_index == len(group) - 1
    if is_left_wall or is_right_wall:
        return "window"
    touches_aisle_left = seat_index == 0 and group_index > 0
    touches_aisle_right = seat_index == len(group) - 1 and group_index < len(groups) - 1
    if touches_aisle_left or touches_aisle_right:
        return "aisle"
    return "middle"


def _section_geometry(index: int, sec: CabinSection, product: Product) -> tuple[SectionGeometry, list[SeatGeometry]]:
    total = sum(len(g) for g in sec.groups) * sec.seat_width + (len(sec.groups) - 1) * sec.aisle_width
    cursor = -total / 2
    seat_x: dict[str, tuple[float, int, int]] = {}
    aisles: list[float] = []
    for gi, group in enumerate(sec.groups):
        for si, letter in enumerate(group):
            seat_x[letter] = (round(cursor + sec.seat_width * (si + 0.5), 3), gi, si)
        cursor += len(group) * sec.seat_width
        if gi < len(sec.groups) - 1:
            aisles.append(round(cursor + sec.aisle_width / 2, 3))
            cursor += sec.aisle_width

    seats: list[SeatGeometry] = []
    for ri, row in enumerate(sec.rows):
        station = round(sec.start_station + ri * sec.pitch, 3)
        for letter, (x, gi, si) in seat_x.items():
            features: list[str] = []
            if row in sec.extra_legroom_rows:
                features.append("extra-legroom")
            if ri == 0:
                features.append("bulkhead")
            seats.append(
                SeatGeometry(
                    code=f"{row}{letter}",
                    row=row,
                    letter=letter,
                    cabin=sec.cabin,
                    deck=sec.deck,
                    section=index,
                    x=x,
                    station=station,
                    position=_classify(gi, si, sec.groups),
                    features=tuple(features),
                )
            )
    end_station = round(sec.start_station + (len(sec.rows) - 1) * sec.pitch + product.seat_length, 3)
    geo = SectionGeometry(
        index=index,
        cabin=sec.cabin,
        deck=sec.deck,
        product=sec.product,
        first_row=sec.rows[0],
        last_row=sec.rows[-1],
        start_station=sec.start_station,
        end_station=end_station,
        aisles=tuple(aisles),
        seat_width=sec.seat_width,
        pitch=sec.pitch,
        groups=sec.groups,
    )
    return geo, seats


@lru_cache(maxsize=None)
def layout_for(code: str) -> AircraftLayout:
    spec = AIRCRAFT[code]
    seats: list[SeatGeometry] = []
    sections: list[SectionGeometry] = []
    for i, sec in enumerate(spec.sections):
        geo, sec_seats = _section_geometry(i, sec, PRODUCTS[sec.product])
        sections.append(geo)
        seats.extend(sec_seats)
    by_code = {s.code: s for s in seats}
    if len(by_code) != len(seats):  # pragma: no cover - configuration error
        raise ValueError(f"duplicate seat codes in {code}")
    return AircraftLayout(spec=spec, seats=tuple(seats), sections=tuple(sections), seats_by_code=by_code)
