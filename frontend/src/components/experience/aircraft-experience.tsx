"use client";

import {
  Armchair,
  Box,
  Check,
  ChevronLeft,
  DoorOpen,
  Eye,
  FastForward,
  Lamp,
  LayoutGrid,
  Moon,
  Pause,
  Plane,
  Play,
  RotateCcw,
  Rewind,
  Sofa,
  Sun,
  Sunset,
  Timer,
  UtensilsCrossed,
  Waves,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { SeatMap2D } from "@/components/seatmap/seat-map-2d";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ShotRequest } from "@/lib/camera/planner";
import { formatMoney } from "@/lib/format";
import { CABIN_LABEL, CABIN_ORDER, type AircraftDetail, type Cabin } from "@/lib/types";
import { cn } from "@/lib/utils";

import type { SeatView } from "./seats";
import { CABIN_LIGHTING } from "./sky";
import { hotspotElements, useExperience, type LightingPreset, type Mode } from "./store";

const Scene = dynamic(() => import("./scene"), {
  ssr: false,
  loading: () => <ViewportPlaceholder label="Preparing the aircraft…" />,
});

function ViewportPlaceholder({ label }: { label: string }) {
  return (
    <div className="hero-sky grid h-full w-full place-items-center">
      <div className="flex flex-col items-center gap-3 text-mist">
        <Plane className="size-8 animate-pulse text-gold" aria-hidden />
        <p className="text-sm">{label}</p>
      </div>
    </div>
  );
}

export function webglAvailable(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

interface Props {
  aircraft: AircraftDetail;
  seats: SeatView[];
  mode: "explore" | "booking";
  selectableCabin: Cabin | null;
  assigned?: Map<string, number>;
  onSelectSeat?: (seat: SeatView) => void;
  onRemoveSeat?: (seat: SeatView) => void;
  currency?: string;
  sidebar?: React.ReactNode;
  heading?: React.ReactNode;
}

export function AircraftExperience({ aircraft, seats, mode, selectableCabin, assigned = new Map(), onSelectSeat, onRemoveSeat, currency = "GBP", sidebar, heading }: Props) {
  const st = useExperience();
  const [gl, setGl] = useState<"unknown" | "yes" | "no">("unknown");
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [announce, setAnnounce] = useState("");
  const byCode = useMemo(() => new Map(seats.map((s) => [s.code, s])), [seats]);
  const selected = useMemo(() => new Set(assigned.keys()), [assigned]);
  const focusedSeat = st.focusedSeat ? byCode.get(st.focusedSeat) ?? null : null;
  const show3d = gl === "yes" && view === "3d";

  useEffect(() => {
    useExperience.getState().reset();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    useExperience.setState({ reducedMotion: reduced, timelapse: !reduced });
    const ok = webglAvailable();
    setGl(ok ? "yes" : "no");
    if (!ok) setView("2d");
  }, [aircraft.code]);

  const go = useCallback(
    (req: ShotRequest, label: string, patch: Partial<{ mode: Mode; cabin: Cabin | null; focusedSeat: string | null }>) => {
      const s = useExperience.getState();
      s.set({ ...patch, label });
      s.setSeatPose({ recline: false, bed: false, tray: false, door: false });
      setAnnounce(`Now viewing: ${label}`);
      if (show3d) s.controller?.goTo(req, label);
    },
    [show3d],
  );

  const exploreAircraft = () => go({ type: "exterior" }, "Exterior", { mode: "exterior", cabin: null, focusedSeat: null });
  const viewCabin = (cabin: Cabin) => go({ type: "cabin", cabin }, `${CABIN_LABEL[cabin]} cabin`, { mode: "cabin", cabin, focusedSeat: null });
  const focusSeat = useCallback(
    (code: string) => {
      const seat = byCode.get(code);
      if (!seat) return;
      go({ type: "seatFocus", seat }, `Seat ${code}`, { mode: "seatFocus", cabin: seat.cabin, focusedSeat: code });
    },
    [byCode, go],
  );
  const experienceSeat = () => focusedSeat && go({ type: "seated", seat: focusedSeat }, `Seated in ${focusedSeat.code}`, { mode: "seated" });
  const windowView = () => focusedSeat && go({ type: "window", seat: focusedSeat }, `Window view from ${focusedSeat.code}`, { mode: "window" });

  const canSelect = (seat: SeatView) => mode === "booking" && seat.status !== "occupied" && (!selectableCabin || seat.cabin === selectableCabin);

  function onViewportKey(e: React.KeyboardEvent) {
    const look = (dx: number, dy: number, zoom?: number) => window.dispatchEvent(new CustomEvent("aso:look", { detail: { dx, dy, zoom } }));
    const keys: Record<string, () => void> = {
      // Pointer drags "grab the view"; keys turn the head, so their signs are inverted.
      ArrowLeft: () => look(40, 0),
      ArrowRight: () => look(-40, 0),
      ArrowUp: () => look(0, 30),
      ArrowDown: () => look(0, -30),
      "+": () => look(0, 0, -120),
      "=": () => look(0, 0, -120),
      "-": () => look(0, 0, 120),
      Escape: () => (st.cabin && st.mode !== "cabin" ? viewCabin(st.cabin) : exploreAircraft()),
    };
    const fn = keys[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  }

  const cabins = CABIN_ORDER.filter((c) => aircraft.cabins.includes(c));
  const product = focusedSeat ? aircraft.products[aircraft.sections[focusedSeat.section].product] : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-3">
        {heading}
        <div className="relative h-[62vh] min-h-[420px] overflow-hidden rounded-2xl border border-white/10 bg-deep lg:h-[72vh]">
          {gl === "unknown" ? (
            <ViewportPlaceholder label="Checking 3D support…" />
          ) : show3d ? (
            <div
              className="absolute inset-0 focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-gold"
              tabIndex={0}
              role="application"
              aria-roledescription="3D aircraft view"
              aria-label={`${aircraft.name}. ${st.label}. Drag or use arrow keys to look around; plus and minus to zoom; Escape to step back.`}
              onKeyDown={onViewportKey}
            >
              <Scene
                aircraft={aircraft}
                seats={seats}
                selectableCabin={selectableCabin}
                selected={selected}
                onSeatClick={focusSeat}
                onCabinClick={viewCabin}
                onLowPerformance={() => toast.message("This device is struggling with 3D. Switch to the 2D seat map any time.", { action: { label: "Use 2D", onClick: () => setView("2d") } })}
              />
            </div>
          ) : (
            <div className="h-full overflow-auto p-4">
              {gl === "no" ? (
                <p className="mb-3 rounded-lg border border-gold/30 bg-gold/10 p-3 text-sm text-ivory">3D isn&apos;t available on this device, so you&apos;re seeing the accessible 2D seat map. Everything — including seat selection — works the same.</p>
              ) : null}
              <SeatMap2D aircraft={aircraft} seats={seats} selectableCabin={selectableCabin} assigned={assigned} focused={st.focusedSeat} onFocusSeat={focusSeat} currency={currency} />
            </div>
          )}

          {show3d ? (
            <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden={st.mode !== "exterior"}>
              {cabins.map((c) => {
                const visible = st.mode === "exterior" && !st.transition.active;
                return (
                  <button
                    key={c}
                    type="button"
                    ref={(el) => {
                      if (el) hotspotElements.set(c, el);
                      else hotspotElements.delete(c);
                    }}
                    onClick={() => viewCabin(c)}
                    tabIndex={visible ? 0 : -1}
                    aria-label={`Enter the ${CABIN_LABEL[c]} cabin`}
                    className={cn(
                      "glass absolute top-0 left-0 rounded-full border border-gold/40 px-3 py-1.5 text-xs font-semibold tracking-[0.18em] whitespace-nowrap text-ivory uppercase shadow-lg transition-opacity hover:border-gold hover:text-gold",
                      visible ? "pointer-events-auto opacity-100" : "opacity-0",
                    )}
                  >
                    {CABIN_LABEL[c]} · {aircraft.seatCounts[c]}
                  </button>
                );
              })}
            </div>
          ) : null}

          {st.reducedMotion && show3d ? <div key={st.label} className="pointer-events-none absolute inset-0 animate-out bg-midnight fade-out duration-300 fill-mode-forwards" aria-hidden /> : null}

          {/* breadcrumb */}
          <div className="pointer-events-none absolute top-3 left-3 flex flex-col gap-1">
            <span className="glass rounded-full px-3 py-1 text-[0.68rem] font-semibold tracking-[0.2em] text-gold uppercase">{aircraft.name}</span>
            <span className="glass self-start rounded-full px-3 py-1 font-display text-lg text-ivory" aria-hidden>
              {st.label}
            </span>
          </div>

          {/* toolbar */}
          <div className="absolute top-3 right-3 flex flex-col items-end gap-2">
            <div className="glass flex items-center gap-1 rounded-full border border-white/10 p-1">
              {gl === "yes" ? (
                <IconToggle label={view === "3d" ? "Switch to 2D seat map" : "Switch to 3D view"} onClick={() => setView(view === "3d" ? "2d" : "3d")}>
                  {view === "3d" ? <LayoutGrid /> : <Box />}
                </IconToggle>
              ) : null}
              {show3d ? (
                <>
                  <IconToggle label="Reset camera" onClick={() => st.controller?.resetLook()}>
                    <RotateCcw />
                  </IconToggle>
                  <IconToggle label={st.reducedMotion ? "Reduced motion on" : "Reduced motion off"} pressed={st.reducedMotion} onClick={() => st.set({ reducedMotion: !st.reducedMotion, timelapse: st.reducedMotion ? st.timelapse : false })}>
                    <Waves />
                  </IconToggle>
                </>
              ) : null}
            </div>
            {show3d ? (
              <div className="glass flex items-center gap-1 rounded-full border border-white/10 p-1">
                {(
                  [
                    [0, "Daylight", Sun],
                    [0.5, "Golden hour", Sunset],
                    [1, "Night", Moon],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <IconToggle key={label} label={label} pressed={!st.timelapse && st.daylight === value} onClick={() => st.set({ daylight: value, timelapse: false })}>
                    <Icon />
                  </IconToggle>
                ))}
                <IconToggle label="Time-lapse daylight" pressed={st.timelapse} onClick={() => st.set({ timelapse: !st.timelapse })}>
                  <Timer />
                </IconToggle>
              </div>
            ) : null}
            {show3d && st.mode !== "exterior" ? (
              <div className="glass flex items-center gap-1 rounded-full border border-white/10 p-1" role="group" aria-label="Cabin lighting">
                {(Object.keys(CABIN_LIGHTING) as LightingPreset[]).map((p) => (
                  <IconToggle key={p} label={`${CABIN_LIGHTING[p].label} lighting`} pressed={st.lighting === p} onClick={() => st.set({ lighting: p })}>
                    <Lamp style={{ color: CABIN_LIGHTING[p].cove }} />
                  </IconToggle>
                ))}
              </div>
            ) : null}
          </div>

          {/* Bottom stack: column-reverse keeps the transition controls above the (possibly wrapping) nav chips. */}
          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col-reverse items-start gap-2">
          {/* guided navigation */}
          <nav aria-label="Explore the aircraft" className="pointer-events-auto flex flex-wrap gap-2">
            <NavChip active={st.mode === "exterior"} onClick={exploreAircraft}>
              <Plane className="size-3.5" aria-hidden /> Explore aircraft
            </NavChip>
            {cabins.map((c) => (
              <NavChip key={c} active={st.cabin === c && st.mode === "cabin"} onClick={() => viewCabin(c)}>
                View {CABIN_LABEL[c]}
              </NavChip>
            ))}
          </nav>

          {/* transition controls for longer, cinematic moves */}
          {st.transition.active && st.transition.long ? (
            <div className="glass pointer-events-auto flex items-center gap-1 self-center rounded-full border border-white/10 p-1" role="group" aria-label="Camera transition">
              <IconToggle label="Reverse" onClick={() => st.controller?.reverse()}>
                <Rewind />
              </IconToggle>
              {st.transition.paused ? (
                <IconToggle label="Resume" onClick={() => st.controller?.resume()}>
                  <Play />
                </IconToggle>
              ) : (
                <IconToggle label="Pause" onClick={() => st.controller?.pause()}>
                  <Pause />
                </IconToggle>
              )}
              <IconToggle label="Skip" onClick={() => st.controller?.skip()}>
                <FastForward />
              </IconToggle>
              <div className="mx-2 h-1 w-24 overflow-hidden rounded-full bg-white/15" aria-hidden>
                <div className="h-full bg-gold" style={{ width: `${Math.round(st.transition.progress * 100)}%` }} />
              </div>
            </div>
          ) : null}
          </div>
        </div>
        <p className="sr-only" aria-live="polite">
          {announce}
        </p>
      </div>

      <aside className="flex flex-col gap-4" aria-label="Seat details and booking summary">
        <section className="rounded-2xl border border-white/10 bg-deep p-4" aria-labelledby="seat-panel-title">
          {focusedSeat && product ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">{CABIN_LABEL[focusedSeat.cabin]} · {product.name}</p>
                  <h2 id="seat-panel-title" className="font-display text-3xl">
                    Seat {focusedSeat.code}
                  </h2>
                  <p className="text-sm text-mist capitalize">
                    {focusedSeat.position} seat · row {focusedSeat.row}
                    {focusedSeat.features.includes("extra-legroom") ? " · extra legroom" : ""}
                    {focusedSeat.features.includes("bulkhead") ? " · bulkhead" : ""}
                  </p>
                </div>
                <Button variant="ghost" size="icon-sm" aria-label="Close seat details" onClick={() => (st.cabin ? viewCabin(st.cabin) : exploreAircraft())}>
                  <X />
                </Button>
              </div>
              <div className="flex items-baseline justify-between rounded-lg bg-white/5 px-3 py-2 text-sm">
                <span className="text-mist">{focusedSeat.status === "occupied" ? "Status" : "Seat selection"}</span>
                <span className={cn("font-semibold", focusedSeat.status === "occupied" ? "text-destructive" : "text-ivory")}>
                  {focusedSeat.status === "occupied" ? "Occupied" : focusedSeat.feeMinor ? formatMoney(focusedSeat.feeMinor, currency) : "Complimentary"}
                </span>
              </div>
              <ul className="space-y-1 text-xs text-mist">
                {product.amenities.slice(0, 4).map((a) => (
                  <li key={a} className="flex gap-2">
                    <Check className="size-3.5 shrink-0 text-gold" aria-hidden /> {a}
                  </li>
                ))}
              </ul>
              {show3d ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={experienceSeat} disabled={st.mode === "seated"}>
                    <Armchair aria-hidden /> Experience this seat
                  </Button>
                  <Button variant="secondary" onClick={windowView} disabled={st.mode === "window"}>
                    <Eye aria-hidden /> Window view
                  </Button>
                  <Button variant="ghost" className="col-span-2" onClick={() => viewCabin(focusedSeat.cabin)}>
                    <ChevronLeft aria-hidden /> Return to cabin
                  </Button>
                </div>
              ) : null}
              {show3d ? (
                <fieldset className="space-y-2 rounded-lg border border-white/10 p-3">
                  <legend className="px-1 text-[0.68rem] font-semibold tracking-[0.2em] text-mist uppercase">Try the seat</legend>
                  <PoseSwitch icon={<Sofa />} label="Recline" checked={st.seatPose.recline} onChange={(v) => st.setSeatPose({ recline: v, bed: v ? st.seatPose.bed : false })} />
                  {product.features.includes("lie-flat") ? <PoseSwitch icon={<Sofa />} label="Lie-flat bed" checked={st.seatPose.bed} onChange={(v) => st.setSeatPose({ bed: v })} /> : null}
                  {product.features.includes("tray-table") ? <PoseSwitch icon={<UtensilsCrossed />} label="Tray table" checked={st.seatPose.tray} onChange={(v) => st.setSeatPose({ tray: v })} /> : null}
                  {product.features.includes("privacy-door") ? <PoseSwitch icon={<DoorOpen />} label="Privacy door open" checked={st.seatPose.door} onChange={(v) => st.setSeatPose({ door: v })} /> : null}
                </fieldset>
              ) : null}
              {mode === "booking" ? (
                assigned.has(focusedSeat.code) ? (
                  <Button variant="outline" className="w-full" onClick={() => onRemoveSeat?.(focusedSeat)}>
                    Remove seat (passenger {assigned.get(focusedSeat.code)})
                  </Button>
                ) : (
                  <Button size="lg" className="w-full" disabled={!canSelect(focusedSeat)} onClick={() => onSelectSeat?.(focusedSeat)}>
                    {focusedSeat.status === "occupied" ? "Seat unavailable" : selectableCabin && focusedSeat.cabin !== selectableCabin ? `Not in your ${CABIN_LABEL[selectableCabin]} fare` : "Select seat"}
                  </Button>
                )
              ) : null}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="eyebrow">Seat preview</p>
              <h2 id="seat-panel-title" className="font-display text-2xl">
                {mode === "booking" ? "Choose your seat" : "Explore any seat"}
              </h2>
              <p className="text-sm text-mist">
                {show3d ? "Pick a cabin, then click any seat. The camera travels there for you — no walking required." : "Choose a seat on the map to see its details."}
              </p>
            </div>
          )}
        </section>
        {show3d ? (
          <details className="group rounded-2xl border border-white/10 bg-deep p-4" open={mode === "booking"}>
            <summary className="cursor-pointer text-sm font-semibold text-ivory marker:text-gold">2D seat map</summary>
            <div className="mt-3 max-h-[46vh] overflow-auto pr-1">
              <SeatMap2D aircraft={aircraft} seats={seats} selectableCabin={selectableCabin} assigned={assigned} focused={st.focusedSeat} onFocusSeat={focusSeat} currency={currency} />
            </div>
          </details>
        ) : null}
        {sidebar}
      </aside>
    </div>
  );
}

function IconToggle({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} aria-pressed={pressed} onClick={onClick} className={cn("rounded-full", pressed && "bg-gold/25 text-gold")}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function NavChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={cn(
        "glass inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold tracking-wide transition",
        active ? "border-gold bg-gold/20 text-gold" : "border-white/15 text-ivory hover:border-gold/60",
      )}
    >
      {children}
    </button>
  );
}

function PoseSwitch({ icon, label, checked, onChange }: { icon: React.ReactNode; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="flex items-center gap-2 text-ivory [&_svg]:size-4 [&_svg]:text-gold">
        {icon}
        {label}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}
