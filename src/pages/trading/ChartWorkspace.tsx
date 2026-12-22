import { useEffect, useState } from "react";
import { safeStorage } from "../../lib/safe-storage.ts";
import { useTradingStore } from "../../services/store.tsx";
import { useCandles } from "../../services/queries.ts";
import type { Symbol } from "../../services/schemas.ts";
import { getPipDigits } from "./utils.ts";
import { TIMEFRAMES, type Timeframe } from "./constants.ts";
import { WORKSPACE_KEY, type ChartLayout } from "./workspace-layout.ts";
import { ChartPanel, type ChartPanelProps } from "./ChartPanel.tsx";

type ChartPanelBaseProps = Omit<
  ChartPanelProps,
  | "candles"
  | "selectedSymbol"
  | "timeframe"
  | "tick"
  | "liveCandle"
  | "symbolInfo"
  | "pipDigits"
>;

interface ChartWorkspaceProps {
  symbols: Symbol[];
  selectedSymbol: string;
  timeframe: Timeframe;
  candles: ChartPanelProps["candles"];
  tick: ChartPanelProps["tick"];
  liveCandle: ChartPanelProps["liveCandle"];
  symbolInfo?: Symbol;
  pipDigits: number;
  baseProps: ChartPanelBaseProps;
  /** Controlled layout: the page owns the switch (in its toolbar) on wide screens. */
  layout?: ChartLayout;
  onLayoutChange?: (layout: ChartLayout) => void;
}

interface ChartSlot {
  symbol: string;
  timeframe: Timeframe;
}

const LAYOUTS = [1, 2, 4] as const;


interface PersistedWorkspace {
  layout: (typeof LAYOUTS)[number];
  slots: ChartSlot[];
  customized: boolean;
}

function loadWorkspace(): PersistedWorkspace | null {
  try {
    const raw = safeStorage.getItem(WORKSPACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedWorkspace;
    return parsed && Array.isArray(parsed.slots) ? parsed : null;
  } catch {
    return null;
  }
}

function seedSlots(selectedSymbol: string, symbols: Symbol[], timeframe: Timeframe): ChartSlot[] {
  const alternatives = symbols.filter((symbol) => symbol.name !== selectedSymbol);
  return Array.from({ length: 4 }, (_, index) => ({
    symbol: index === 0 ? selectedSymbol : alternatives[index - 1]?.name ?? selectedSymbol,
    timeframe,
  }));
}

export function ChartWorkspace({
  symbols,
  selectedSymbol,
  timeframe,
  candles,
  tick,
  liveCandle,
  symbolInfo,
  pipDigits,
  baseProps,
  layout: controlledLayout,
  onLayoutChange,
}: ChartWorkspaceProps) {
  const [persisted] = useState(loadWorkspace);
  const [ownLayout, setOwnLayout] = useState<ChartLayout>(persisted?.layout ?? 1);
  const layout = controlledLayout ?? ownLayout;
  const setLayout = onLayoutChange ?? setOwnLayout;
  const [customized, setCustomized] = useState(persisted?.customized ?? false);
  const [slots, setSlots] = useState<ChartSlot[]>(
    () => persisted?.slots ?? seedSlots(selectedSymbol, symbols, timeframe),
  );

  // Until the user picks their own symbols, derive secondary tiles from the
  // current instrument list at render time — late-loading watchlists fill in
  // without an effect (no setState-in-effect, no ref reads during render).
  const effectiveSlots = customized ? slots : seedSlots(selectedSymbol, symbols, timeframe);

  // Layout and slot choices survive reloads.
  useEffect(() => {
    safeStorage.setItem(WORKSPACE_KEY, JSON.stringify({ layout, slots, customized }));
  }, [layout, slots, customized]);

  const visibleSlots = effectiveSlots.map((slot, index) =>
    index === 0 ? { symbol: selectedSymbol, timeframe } : slot,
  );

  const updateSlot = (index: number, patch: Partial<ChartSlot>) => {
    setSlots((current) => {
      const base = customized ? current : seedSlots(selectedSymbol, symbols, timeframe);
      return base.map((slot, slotIndex) =>
        slotIndex === index ? { ...slot, ...patch } : slot,
      );
    });
    setCustomized(true);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`${layout === 1 ? (onLayoutChange ? "hidden" : "hidden md:flex") : onLayoutChange ? "flex md:hidden" : "flex"} axin-layoutbar h-8 shrink-0 items-center justify-end gap-1 border-b border-border bg-card px-2`}>
        <span className="mr-2 text-[10px] text-muted-foreground">Grafik düzeni</span>
        {LAYOUTS.map((count) => (
          <button
            key={count}
            type="button"
            onClick={() => setLayout(count)}
            aria-pressed={layout === count}
            title={count === 1 ? "Single chart" : count === 2 ? "Two charts" : "Four charts"}
            className={`rounded px-2 py-0.5 text-xs transition-colors ${
              layout === count
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary"
            }`}
          >
            {count === 1 ? "1" : count === 2 ? "2" : "4"}
          </button>
        ))}
      </div>

      <div
        className={`grid min-h-0 flex-1 gap-px bg-border ${
          layout === 1
            ? "grid-cols-1 grid-rows-1"
            : layout === 2
              ? "grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1"
              : "grid-cols-2 grid-rows-2"
        }`}
      >
        {visibleSlots.slice(0, layout).map((slot, index) => {
          const isPrimary = index === 0;
          return (
            <ChartTile
              key={index}
              index={index}
              slot={slot}
              symbols={symbols}
              isPrimary={isPrimary}
              primaryCandles={candles}
              primaryTick={tick}
              primaryLiveCandle={liveCandle}
              primarySymbolInfo={symbolInfo}
              primaryPipDigits={pipDigits}
              baseProps={baseProps}
              onSymbolChange={(symbol) => updateSlot(index, { symbol })}
              onTimeframeChange={(nextTimeframe) => updateSlot(index, { timeframe: nextTimeframe })}
            />
          );
        })}
      </div>
    </div>
  );
}

function ChartTile({
  index,
  slot,
  symbols,
  isPrimary,
  primaryCandles,
  primaryTick,
  primaryLiveCandle,
  primarySymbolInfo,
  primaryPipDigits,
  baseProps,
  onSymbolChange,
  onTimeframeChange,
}: {
  index: number;
  slot: ChartSlot;
  symbols: Symbol[];
  isPrimary: boolean;
  primaryCandles: ChartPanelProps["candles"];
  primaryTick: ChartPanelProps["tick"];
  primaryLiveCandle: ChartPanelProps["liveCandle"];
  primarySymbolInfo?: Symbol;
  primaryPipDigits: number;
  baseProps: ChartPanelBaseProps;
  onSymbolChange: (symbol: string) => void;
  onTimeframeChange: (timeframe: Timeframe) => void;
}) {
  const { data = [] } = useCandles(slot.symbol, slot.timeframe, 1_500, undefined, !isPrimary);
  const ticks = useTradingStore((state) => state.ticks);
  const liveCandleUpdates = useTradingStore((state) => state.liveCandleUpdates);
  const info = symbols.find((item) => item.name === slot.symbol);
  const slotTick = ticks[slot.symbol];
  const slotLiveCandle = liveCandleUpdates[`${slot.symbol}:${slot.timeframe}`];

  const chartCandles = isPrimary ? primaryCandles : data;
  const chartTick = isPrimary ? primaryTick : slotTick;
  const chartLiveCandle = isPrimary ? primaryLiveCandle : slotLiveCandle;
  const chartSymbolInfo = isPrimary ? primarySymbolInfo : info;

  return (
    <section className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-background">
      {index > 0 && (
        <div className="flex h-7 shrink-0 items-center gap-2 border-b border-border bg-card px-2">
          <select
            aria-label={`Chart ${index + 1} symbol`}
            value={slot.symbol}
            onChange={(event) => onSymbolChange(event.target.value)}
            className="min-w-0 max-w-[55%] bg-transparent text-xs font-semibold outline-none"
          >
            {symbols.map((symbol) => (
              <option key={symbol.id || symbol.name} value={symbol.name}>
                {symbol.name}
              </option>
            ))}
          </select>
          <select
            aria-label={`Chart ${index + 1} timeframe`}
            value={slot.timeframe}
            onChange={(event) => onTimeframeChange(event.target.value as Timeframe)}
            className="ml-auto bg-transparent text-xs text-muted-foreground outline-none"
          >
            {TIMEFRAMES.map((timeframe) => (
              <option key={timeframe} value={timeframe}>{timeframe}</option>
            ))}
          </select>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <ChartPanel
          {...baseProps}
          syncGroupId="trading-workspace"
          candles={chartCandles ?? []}
          selectedSymbol={slot.symbol}
          timeframe={slot.timeframe}
          tick={chartTick}
          liveCandle={chartLiveCandle}
          symbolInfo={chartSymbolInfo}
          pipDigits={isPrimary ? primaryPipDigits : getPipDigits(chartSymbolInfo, slot.symbol)}
          drawingTool={isPrimary ? baseProps.drawingTool : "none"}
          drawings={isPrimary ? baseProps.drawings : []}
          onAddDrawing={isPrimary ? baseProps.onAddDrawing : () => undefined}
          onUpdateDrawing={isPrimary ? baseProps.onUpdateDrawing : undefined}
          onRemoveDrawing={isPrimary ? baseProps.onRemoveDrawing : undefined}
          onDrawingComplete={isPrimary ? baseProps.onDrawingComplete : undefined}
          onDrawingToolSelect={isPrimary ? baseProps.onDrawingToolSelect : undefined}
          onUndoDrawing={isPrimary ? baseProps.onUndoDrawing : undefined}
          onRedoDrawing={isPrimary ? baseProps.onRedoDrawing : undefined}
          onQuickOrder={isPrimary ? baseProps.onQuickOrder : undefined}
          onClearDrawings={isPrimary ? baseProps.onClearDrawings : undefined}
          onClearIndicators={isPrimary ? baseProps.onClearIndicators : undefined}
          positions={baseProps.positions.filter((position) => position.symbolName === slot.symbol)}
          orders={baseProps.orders.filter((order) => order.symbolName === slot.symbol)}
          isReplaying={isPrimary ? baseProps.isReplaying : false}
          replayTradeEvents={isPrimary ? baseProps.replayTradeEvents : undefined}
        />
      </div>
    </section>
  );
}
