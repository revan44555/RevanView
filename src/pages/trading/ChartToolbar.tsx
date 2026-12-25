import { CHART_TYPES, SCALE_MODES, setChartStyle, useChartStyle, type ChartType, type ScaleMode } from "./chart-style.ts";
import { isTradingViewAllowed } from "../../components/TradingViewWidgets.tsx";
import { ArrowUpDown, BarChart3, Camera, ChevronDown, History, Maximize2, Search, Star, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { sendChartCommand } from "../../lib/chart-events.ts";
import { INDICATOR_REGISTRY, type IndicatorType } from "../../lib/indicators.ts";
import { cn } from "../../lib/utils.ts";
import {
  REPLAY_ENABLED,
  QUICK_TIMEFRAMES,
  type DrawingLine,
  type DrawingTool,
  type MagnetMode,
  type Timeframe,
} from "./constants.ts";
import { TimeframeSelect } from "./TimeframeSelect.tsx";
import { ChartTemplatesMenu } from "./ChartTemplatesMenu.tsx";
import { ReplayHUD } from "./ReplayHUD.tsx";
import { DrawingToolsDropdown, PluginsDropdown } from "./ChartToolbarMenus.tsx";

/** Desktop counterpart of the phone's "Grafik türü" sheet. */
function ChartStyleSelects() {
  const { type, scale } = useChartStyle();
  const box = "rounded-md bg-transparent px-1 py-1 text-xs text-muted-foreground hover:bg-secondary/80 hover:text-foreground [&>option]:bg-background";
  return (
    <div className="ml-1 hidden shrink-0 items-center md:flex">
      <select aria-label="Grafik türü" title="Grafik türü" value={type} onChange={(e) => setChartStyle({ type: e.target.value as ChartType })} className={box}>
        {CHART_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      <select aria-label="Fiyat ölçeği" title="Fiyat ölçeği" value={scale} onChange={(e) => setChartStyle({ scale: e.target.value as ScaleMode })} className={box}>
        {SCALE_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>
    </div>
  );
}

export interface ChartToolbarProps {
  selectedSymbol: string;
  symbols: Array<{
    id?: string;
    name: string;
    displayName?: string | null;
    assetClass?: string;
    baseCurrency?: string;
    quoteCurrency?: string;
    category?: string;
    isActive?: boolean;
  }>;
  onSymbolChange: (s: string) => void;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  activeIndicators: IndicatorType[];
  onToggleIndicator: (type: IndicatorType) => void;
  showIndicatorMenu: boolean;
  onToggleIndicatorMenu: () => void;
  drawingTool: DrawingTool;
  onDrawingTool: (t: DrawingTool) => void;
  drawings: DrawingLine[];
  onClearDrawings: () => void;
  rightPanel: string;
  onRightPanel: (p: "order" | "watchlist" | "tv-analysis") => void;
  showRightPanel: boolean;
  onToggleRightPanel: () => void;
  tick?: { bid: number; ask: number; timestamp: number };
  symbolInfo?: {
    tickSize?: number;
    pipSize?: number;
    lotSize?: number;
    minLot?: number;
    maxLot?: number;
    lotStep?: number;
    contractSize?: number;
    marginPercent?: number;
    commission?: number;
  };
  isReplaying?: boolean;
  /** Account whose sessions can be replayed — mounts the replay HUD when set. */
  replayAccountId?: string | null;
  activePlugins?: string[];
  onTogglePlugin?: (id: string) => void;
  /** Replace the full indicator list (template load). Enables the templates menu. */
  onSetIndicators?: (indicators: IndicatorType[]) => void;
  /** Replace the full plugin list (template load). Enables the templates menu. */
  onSetPlugins?: (ids: string[]) => void;
  magnetMode?: MagnetMode;
  onCycleMagnet?: () => void;
  stayInDrawingMode?: boolean;
  onToggleStayInDrawingMode?: () => void;
  /** Extra controls at the right end (layout, theme, feed state). */
  trailing?: ReactNode;
}

export function ChartToolbar({
  selectedSymbol,
  symbols,
  onSymbolChange,
  timeframe,
  onTimeframeChange,
  activeIndicators,
  onToggleIndicator,
  showIndicatorMenu,
  onToggleIndicatorMenu,
  drawingTool,
  onDrawingTool,
  drawings,
  onClearDrawings,
  rightPanel,
  onRightPanel,
  showRightPanel,
  onToggleRightPanel,
  isReplaying = false,
  replayAccountId,
  activePlugins = [],
  onTogglePlugin,
  onSetIndicators,
  onSetPlugins,
  magnetMode = "none",
  onCycleMagnet,
  stayInDrawingMode = false,
  onToggleStayInDrawingMode,
  trailing,
}: ChartToolbarProps) {
  const [showSymbolSearch, setShowSymbolSearch] = useState(false);
  const [symbolFilter, setSymbolFilter] = useState("");
  const [showReplay, setShowReplay] = useState(false);

  const filteredSymbols = symbols.filter(
    (s) =>
      s.name.toLowerCase().includes(symbolFilter.toLowerCase()) ||
      (s.category || "").toLowerCase().includes(symbolFilter.toLowerCase()),
  );

  return (
    <div className="flex items-center gap-1 px-2 py-1 border-b border-border bg-card text-xs shrink-0 overflow-x-auto md:overflow-visible flex-nowrap md:flex-wrap no-scrollbar">
      {/* Symbol Selector — TradingView style */}
      <div className="relative shrink-0">
        <button
          onClick={() => setShowSymbolSearch((v) => !v)}
          className="flex min-h-9 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-bold tracking-tight hover:bg-secondary"
        >
          <Search className="h-4 w-4 md:hidden" aria-hidden="true" />
          <span className="sr-only md:not-sr-only">{selectedSymbol}</span>
          <ChevronDown className="hidden h-3 w-3 opacity-60 md:block" />
        </button>

        {showSymbolSearch && (
          <>
            {/* Mobile: full-screen modal (avoids parent overflow clipping) */}
            <div
              className="md:hidden fixed inset-0 z-[100] bg-black/60"
              onClick={() => setShowSymbolSearch(false)}
            >
              <div
                className="fixed inset-x-0 top-0 bg-card border-b border-border shadow-2xl flex flex-col max-h-[85vh]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-2 p-3 border-b border-border">
                  <Search className="h-4 w-4 text-muted-foreground shrink-0" />
                  <input
                    autoFocus
                    placeholder="Sembol ara..."
                    value={symbolFilter}
                    onChange={(e) => setSymbolFilter(e.target.value)}
                    className="flex-1 bg-transparent text-base outline-none"
                  />
                  <button
                    onClick={() => {
                      setShowSymbolSearch(false);
                      setSymbolFilter("");
                    }}
                    className="p-1.5 rounded-md hover:bg-secondary"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto overscroll-contain">
                  {filteredSymbols.length === 0 ? (
                    <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                      No symbols match &ldquo;{symbolFilter}&rdquo;
                    </div>
                  ) : (
                    filteredSymbols.map((s) => (
                      <button
                        key={s.id || s.name}
                        onClick={() => {
                          onSymbolChange(s.name);
                          setShowSymbolSearch(false);
                          setSymbolFilter("");
                        }}
                        className={cn(
                          "w-full flex items-center justify-between px-4 py-3 text-base hover:bg-secondary border-b border-border/40 active:bg-secondary",
                          s.name === selectedSymbol && "bg-secondary",
                        )}
                      >
                        <div className="flex flex-col items-start">
                          <span className="font-semibold">{s.name}</span>
                          {s.displayName && s.displayName !== s.name && (
                            <span className="text-xs text-muted-foreground">{s.displayName}</span>
                          )}
                        </div>
                        <span className="text-muted-foreground text-xs uppercase tracking-wide">
                          {s.category || s.assetClass}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Desktop: absolute dropdown */}
            <div className="hidden md:block absolute top-full left-0 z-50 mt-1 w-64 bg-card border border-border rounded-lg shadow-xl overflow-hidden">
              <input
                autoFocus
                placeholder="Sembol ara..."
                value={symbolFilter}
                onChange={(e) => setSymbolFilter(e.target.value)}
                className="w-full px-3 py-2 text-sm border-b border-border bg-card"
              />
              <div className="max-h-60 overflow-y-auto">
                {filteredSymbols.map((s) => (
                  <button
                    key={s.id || s.name}
                    onClick={() => {
                      onSymbolChange(s.name);
                      setShowSymbolSearch(false);
                      setSymbolFilter("");
                    }}
                    className={cn(
                      "w-full flex items-center justify-between px-3 py-1.5 text-sm hover:bg-secondary",
                      s.name === selectedSymbol && "bg-secondary",
                    )}
                  >
                    <span className="font-medium">{s.name}</span>
                    {s.displayName && s.displayName !== s.name && (
                      <span className="text-xs text-muted-foreground ml-2 mr-auto">{s.displayName}</span>
                    )}
                    <span className="text-muted-foreground text-xs">{s.category}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>


      {/* Timeframe Selector — locked to 1m while a replay session is active */}
      <div className="hidden md:flex items-center ml-1 shrink-0">
        {QUICK_TIMEFRAMES.map((tf) => (
          <button
            key={tf}
            onClick={() => onTimeframeChange(tf)}
            disabled={isReplaying}
            aria-pressed={tf === timeframe}
            title={isReplaying ? "Timeframe is fixed to 1m during replay" : `Change timeframe to ${tf}`}
            className={cn(
              "min-h-9 min-w-9 rounded-md px-2 py-1.5 text-xs font-medium transition-all md:min-h-0 md:min-w-0 md:px-1.5 md:py-1",
              tf === timeframe
                ? "bg-primary text-primary-foreground shadow-sm"
                : "hover:bg-secondary/80 text-muted-foreground hover:text-foreground",
              isReplaying && "opacity-40 cursor-default",
            )}
          >
            {tf}
          </button>
        ))}
        {/* One of the less used ones shows its name; otherwise just an arrow. */}
        {QUICK_TIMEFRAMES.includes(timeframe) ? (
          <span className="relative flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary/80">
            <ChevronDown className="h-3.5 w-3.5" />
            <TimeframeSelect value={timeframe} disabled={isReplaying} onChange={onTimeframeChange} className="absolute inset-0 opacity-0" />
          </span>
        ) : (
          <TimeframeSelect value={timeframe} disabled={isReplaying} onChange={onTimeframeChange} className="w-14 rounded-md !border-0 bg-primary px-1 py-1 text-xs font-medium text-primary-foreground" />
        )}
      </div>

      <ChartStyleSelects />

      {/* Session replay controls — disabled until the feature is QA'd */}
      {REPLAY_ENABLED && replayAccountId != null && (
        <div className="relative hidden shrink-0 md:block">
          <button
            type="button"
            onClick={() => setShowReplay((v) => !v)}
            aria-label="Replay"
            aria-expanded={showReplay || isReplaying}
            title="Replay"
            className={cn("rounded px-1.5 py-1 hover:bg-secondary", showReplay || isReplaying ? "text-primary" : "text-muted-foreground")}
          >
            <History className="h-3.5 w-3.5" />
          </button>
          {/* A popover keeps the toolbar on one line; it stays open while a session runs. */}
          {(showReplay || isReplaying) && (
            <div className="absolute left-0 top-full z-40 mt-1 rounded-md bg-card shadow-xl">
              <ReplayHUD accountId={replayAccountId} />
            </div>
          )}
        </div>
      )}

      {/* Chart layout templates (save/load/autosave) */}
      {onSetIndicators && onSetPlugins && (
        <ChartTemplatesMenu
          activeIndicators={activeIndicators}
          onSetIndicators={onSetIndicators}
          activePlugins={activePlugins}
          onSetPlugins={onSetPlugins}
        />
      )}

      <div className="h-4 border-l border-border mx-1 hidden md:block" />

      {/* Indicators */}
      {
        <div className="relative hidden md:block">
          <button
            onClick={onToggleIndicatorMenu}
            aria-label="Göstergeler"
            className={cn(
              "flex items-center gap-1 px-2 py-1 rounded text-xs",
              activeIndicators.length > 0
                ? "bg-primary/20 text-primary"
                : "hover:bg-secondary text-muted-foreground",
            )}
          >
            <BarChart3 className="h-3 w-3" />
            <span className="hidden 2xl:inline">Göstergeler</span>
            {activeIndicators.length > 0 && (
              <span className="bg-primary text-primary-foreground rounded-full px-1 text-[9px]">
                {activeIndicators.length}
              </span>
            )}
          </button>

          {showIndicatorMenu && (
            <div className="absolute top-full left-0 z-50 mt-1 w-64 bg-card border border-border rounded-lg shadow-xl p-2 space-y-0.5">
              {INDICATOR_REGISTRY.map((ind) => (
                <button
                  key={ind.type}
                  onClick={() => onToggleIndicator(ind.type)}
                  className={cn(
                    "w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm hover:bg-secondary text-left",
                    activeIndicators.includes(ind.type) && "bg-secondary",
                  )}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: ind.color }}
                  />
                  <span className="flex-1">{ind.label}</span>
                  <span className="text-[10px] text-muted-foreground">{ind.pane}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      }

      {/* Drawing Tools — pencil icon with dropdown */}
      {
        <div className="hidden md:flex items-center gap-0.5">
          <DrawingToolsDropdown
            drawingTool={drawingTool}
            onDrawingTool={onDrawingTool}
            drawings={drawings}
            onClearDrawings={onClearDrawings}
            magnetMode={magnetMode}
            onCycleMagnet={onCycleMagnet}
            stayInDrawingMode={stayInDrawingMode}
            onToggleStayInDrawingMode={onToggleStayInDrawingMode}
          />
          {onTogglePlugin && (
            <PluginsDropdown activePlugins={activePlugins} onTogglePlugin={onTogglePlugin} />
          )}
        </div>
      }

      <div className="flex-1 hidden md:block" />

      {/* Right Panel Toggles */}
      <div className="hidden md:flex items-center gap-0.5">
        <ToolButton
          icon={ArrowUpDown}
          tooltip="Order Panel"
          active={showRightPanel && rightPanel === "order"}
          onClick={() => onRightPanel("order")}
        />
        <ToolButton
          icon={BarChart3}
          tooltip="Watchlist"
          active={showRightPanel && rightPanel === "watchlist"}
          onClick={() => onRightPanel("watchlist")}
        />
        {isTradingViewAllowed() && (
          <ToolButton
            icon={Star}
            tooltip="TradingView Analysis"
            active={showRightPanel && rightPanel === "tv-analysis"}
            onClick={() => onRightPanel("tv-analysis")}
          />
        )}
        <ToolButton icon={Camera} tooltip="Ekran görüntüsü" active={false} onClick={() => sendChartCommand("screenshot")} />
        <div className="h-4 border-l border-border mx-1" />
        <button
          onClick={onToggleRightPanel}
          className="px-1.5 py-1 rounded hover:bg-secondary text-muted-foreground"
        >
          <Maximize2 className="h-3 w-3" />
        </button>
        {trailing}
      </div>
    </div>
  );
}

export function ToolButton({
  icon: Icon,
  tooltip,
  active,
  onClick,
}: {
  icon: LucideIcon;
  tooltip: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={tooltip}
      className={cn(
        "px-1.5 py-1 rounded",
        active ? "bg-primary/20 text-primary" : "hover:bg-secondary text-muted-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

