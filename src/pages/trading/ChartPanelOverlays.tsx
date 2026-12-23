import { Clock, ListTree } from "lucide-react";
import { cn } from "../../lib/utils.ts";
import type { DrawingLine, Timeframe } from "./constants.ts";
import {
  DrawingFloatingToolbar,
  DrawingSettingsDialog,
} from "./DrawingToolsOverlay.tsx";
import { ObjectTreePanel } from "./ObjectTreePanel.tsx";

type OhlcvLegend = {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  change: number;
};

type TickData = { bid: number; ask: number; timestamp: number };

function OhlcvCell({
  label,
  value,
  digits,
  up,
  bold,
}: {
  label: string;
  value: number;
  digits: number;
  up: boolean;
  bold?: boolean;
}) {
  return (
    <>
      <span className={cn("text-muted-foreground/70", !bold && "hidden sm:inline")}>{label}</span>
      <span
        className={cn(
          !bold && "hidden sm:inline",
          up ? "text-[#0ecb81]" : "text-[#f6465d]",
          bold ? "font-semibold" : "font-medium",
        )}
      >
        {value.toFixed(digits)}
      </span>
    </>
  );
}

function OhlcvLegendRow({ legend, pipDigits }: { legend: OhlcvLegend; pipDigits: number }) {
  const up = legend.c >= legend.o;
  return (
    <>
      <OhlcvCell label="O" value={legend.o} digits={pipDigits} up={up} />
      <OhlcvCell label="H" value={legend.h} digits={pipDigits} up={up} />
      <OhlcvCell label="L" value={legend.l} digits={pipDigits} up={up} />
      <OhlcvCell label="C" value={legend.c} digits={pipDigits} up={up} bold />
      <span
        className={cn("font-semibold", legend.change >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]")}
      >
        {legend.change >= 0 ? "+" : ""}
        {legend.change.toFixed(2)}%
      </span>
      {legend.v > 0 && (
        <>
          <span className="text-muted-foreground/70">V</span>
          <span className="text-foreground/60">{legend.v.toLocaleString()}</span>
        </>
      )}
    </>
  );
}

function BidAskRow({ tick, pipDigits }: { tick: TickData; pipDigits: number }) {
  const spread = tick.bid >= 20 ? (tick.ask - tick.bid).toFixed(2) : ((tick.ask - tick.bid) * 10 ** pipDigits).toFixed(1);
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[9px] font-mono md:gap-2 md:text-[10px]">
      <span className="text-muted-foreground/50">Bid</span>
      <span className="text-[#0ecb81]/80">{tick.bid.toFixed(pipDigits)}</span>
      <span className="text-muted-foreground/50">Ask</span>
      <span className="text-[#f6465d]/80">{tick.ask.toFixed(pipDigits)}</span>
      <span className="text-muted-foreground/50">Spread</span>
      <span className="text-foreground/50">{spread}</span>
    </div>
  );
}

// Symbol / timeframe / OHLCV / countdown header in the chart's top-left corner.
// Extracted so the visibility branching doesn't inflate ChartPanel's CC.
export function ChartLegendHeader({
  selectedSymbol,
  timeframe,
  legend,
  countdown,
  tick,
  pipDigits,
  showOhlcLegend,
  showCountdown,
}: {
  selectedSymbol: string;
  timeframe: Timeframe;
  legend: OhlcvLegend | null;
  countdown: string;
  tick?: TickData;
  pipDigits: number;
  showOhlcLegend: boolean;
  showCountdown: boolean;
}) {
  return (
    <div className="absolute left-2 right-20 top-2 z-10 max-w-[calc(100%-5.5rem)] pointer-events-none select-none md:left-14">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-mono leading-none mb-1 md:text-[11px]">
        <span className="hidden text-foreground font-bold text-xs tracking-tight md:inline md:text-[13px]">
          {selectedSymbol}
        </span>
        <span className="hidden text-muted-foreground font-medium md:inline">{timeframe}</span>
        {legend && showOhlcLegend && <OhlcvLegendRow legend={legend} pipDigits={pipDigits} />}
        {countdown && showCountdown && (
          <span className="hidden text-muted-foreground/60 items-center gap-0.5 md:flex">
            <Clock className="h-2.5 w-2.5 opacity-50" />
            {countdown}
          </span>
        )}
      </div>
      {/* Secondary info row: Bid / Ask / Spread */}
      {tick && (
        <div className="axin-bidask hidden md:block">
          <BidAskRow tick={tick} pipDigits={pipDigits} />
        </div>
      )}
    </div>
  );
}

// Floating toolbar / settings dialog for the currently selected drawing.
// Extracted so the selection branching doesn't inflate ChartPanel's CC.
export function DrawingOverlays({
  drawing,
  showSettings,
  currentTf,
  onUpdate,
  onClone,
  onRemove,
  onOpenSettings,
  onCloseSettings,
}: {
  drawing: DrawingLine | null;
  showSettings: boolean;
  currentTf: string;
  onUpdate: (d: DrawingLine) => void;
  onClone: () => void;
  onRemove: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
}) {
  if (!drawing) return null;
  if (showSettings) {
    return (
      <DrawingSettingsDialog
        drawing={drawing}
        currentTf={currentTf}
        onUpdate={onUpdate}
        onRemove={onRemove}
        onClose={onCloseSettings}
      />
    );
  }
  return (
    <DrawingFloatingToolbar
      drawing={drawing}
      onUpdate={onUpdate}
      onClone={onClone}
      onRemove={onRemove}
      onOpenSettings={onOpenSettings}
    />
  );
}

// Object-tree toggle button + panel. Extracted so the open/close branching
// doesn't inflate ChartPanel's cognitive complexity.
export function ObjectTreeOverlay({
  drawings,
  selectedIds,
  pipDigits,
  currentTf,
  open,
  onToggle,
  onSelect,
  onUpdate,
  onRemove,
  onReorder,
}: {
  drawings: DrawingLine[];
  selectedIds: string[];
  pipDigits: number;
  currentTf: string;
  open: boolean;
  onToggle: () => void;
  onSelect: (d: DrawingLine) => void;
  onUpdate: (d: DrawingLine) => void;
  onRemove: (id: string) => void;
  onReorder: (d: DrawingLine, dir: "front" | "back") => void;
}) {
  if (drawings.length === 0 && !open) return null;
  return (
    <>
      <button
        type="button"
        title="Object tree (drawings)"
        onClick={onToggle}
        className={cn(
          "hidden md:block absolute bottom-2 left-2 z-10 p-1.5 rounded-md border border-border bg-card/90 shadow",
          open ? "text-primary" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <ListTree className="h-3.5 w-3.5" />
      </button>
      {open && (
        <ObjectTreePanel
          drawings={drawings}
          selectedIds={selectedIds}
          pipDigits={pipDigits}
          currentTf={currentTf}
          onSelect={onSelect}
          onUpdate={onUpdate}
          onRemove={onRemove}
          onReorder={onReorder}
          onClose={onToggle}
        />
      )}
    </>
  );
}


