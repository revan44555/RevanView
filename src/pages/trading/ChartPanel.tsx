import { intervalMs } from "../../adapter/intervals.ts";
import { useQueryClient } from "@tanstack/react-query";
import { isHyperliquidMode } from "../../hyperliquid/ui/mode.ts";
import {
  CandlestickSeries,
  type CandlestickData,
  createSeriesMarkers,
  createTextWatermark,
  HistogramSeries,
  type HistogramData,
  ColorType,
  CrosshairMode,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesPrimitive,
  LineStyle,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import {
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useChartPreferences } from "../../hooks/useChartPreferences.ts";
import {
  detectCrossings,
  playAlertBeep,
} from "../../lib/chart-plugins/drawing-tools/line-alerts.ts";
import { DrawingToolsManager } from "../../lib/chart-plugins/drawing-tools/manager.ts";
import type { IndicatorType } from "../../lib/indicators.ts";
import { useChartStyleSeries } from "./chart-style.ts";
import { getAdapter, hasAdapter } from "../../adapter/registry.ts";
import { useTradingStore } from "../../services/trading-store.ts";
import { chartTimeFormatters } from "./chart-time.ts";
import { saveChartImage } from "./chart-screenshot.ts";
import { useChartCommand } from "../../lib/chart-events.ts";
import { cn } from "../../lib/utils.ts";
import type { Candle, Order, Position, Symbol } from "../../services/schemas.ts";
import { toast } from "../../services/toast.ts";
import {
  CHART_COLORS,
  type DrawingLine,
  type DrawingTool,
  type MagnetMode,
  mergeChartColors,
  type Timeframe,
} from "./constants.ts";
import { ChartContextMenu } from "./ChartContextMenu.tsx";
import { ChartSettingsDialog } from "./ChartSettingsDialog.tsx";
import { DrawingContextMenu } from "./DrawingToolsOverlay.tsx";
import { DrawingToolRail } from "./DrawingToolRail.tsx";
import { DRAWING_STYLES_EVENT, getStyleDefaults } from "./drawingStyles.ts";
import { useChallengeLevels } from "./useChallengeLevels.ts";
import { useIndicators } from "./useIndicators.ts";
import { useSlTpDrag } from "./useSlTpDrag.ts";
import { useChartData } from "./chart-data.ts";
import { registerChartSync } from "./chart-sync.ts";
import { makeHistoryLoader, type LoadMoreState } from "./chart-history.ts";
import { ChartLegendHeader, DrawingOverlays, ObjectTreeOverlay } from "./ChartPanelOverlays.tsx";
import { attachPlugins, detachPlugins } from "./chart-plugin-overlays.ts";
import { addOrderOverlay, addPositionOverlay, clearPriceLines, type OverlayOpts, type SlTpMap } from "./chart-price-overlays.ts";
import { buildReplayMarker } from "./chart-replay-markers.ts";
import {
  getMinMove,
} from "./utils.ts";
import {
  applyBidAskLines,
  applyServerCandle,
  applyTick,
  candleToLegend,
  legendFromSeries,
  reapplyLive,
  replayBufferedLive,
  requestGapRefetch,
  scheduleStaleRefetch,
  scrollOrFit,
  type OhlcvLegend,
  type RtCtx,
  type MutableRef as Ref,
} from "./chart-realtime.ts";
import { attachLastPrice } from "./last-price.ts";
import { TextEditor } from "./TextEditor.tsx";
import { isPhone } from "./drawingStyles.ts";
import { Ellipsis, Plus } from "lucide-react";
import { ReplayPicker } from "./ReplayPicker.tsx";

// ── Props ────────────────────────────────────────────────────

export interface ChartPanelProps {
  candles: Candle[];
  selectedSymbol: string;
  timeframe: Timeframe;
  isDark: boolean;
  activeIndicators: IndicatorType[];
  drawingTool: DrawingTool;
  drawings: DrawingLine[];
  onAddDrawing: (d: DrawingLine) => void;
  onUpdateDrawing?: (d: DrawingLine) => void;
  onRemoveDrawing?: (id: string) => void;
  /** Called when a drawing completes/cancels so the parent can disarm the tool. */
  onDrawingComplete?: () => void;
  /** Alt+T/H/F/R keyboard shortcut pressed — arm the given tool. */
  onDrawingToolSelect?: (t: DrawingTool) => void;
  onUndoDrawing?: () => void;
  onRedoDrawing?: () => void;
  /** Snap drawing anchors to candle O/H/L/C — off / weak (near) / strong (always). */
  magnetMode?: MagnetMode;
  /** Keep the drawing tool armed after each placement. */
  stayInDrawingMode?: boolean;
  positions: Position[];
  orders: Order[];
  tick?: { bid: number; ask: number; timestamp: number };
  liveCandle?: {
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    timestamp: number;
  };
  pipDigits: number;
  symbolInfo?: Symbol;
  onModifyPosition?: (
    positionId: string,
    mods: { takeProfit?: number | null; stopLoss?: number | null },
  ) => void;
  replayTradeEvents?: Array<{
    id: string;
    type: "entry" | "exit" | "violation";
    timestamp: string;
    symbolName: string | null;
    side: string | null;
    price: number | null;
    pnl: number | null;
    ruleCode?: string;
  }>;
  activePlugins?: string[];
  /** Toggle a chart plugin (session breaks etc.) — used by the settings dialog. */
  onTogglePlugin?: (id: string) => void;
  /** Account equity — feeds the position tool's $-risk / size readout. */
  accountEquity?: number;
  /** Active account — enables the challenge-aware level overlay. */
  accountId?: string | null;
  /** Context-menu quick order at the clicked price (opens the confirm dialog). */
  onQuickOrder?: (side: "BUY" | "SELL", type: "LIMIT" | "STOP", price: number) => void;
  /** Context-menu "Remove N drawings". */
  onClearDrawings?: () => void;
  /** Context-menu "Remove N indicators". */
  onClearIndicators?: () => void;
  /**
   * Session replay is active — candles are a historical slice, so the
   * staleness watchdog must not treat the old last-bar as a data gap.
   */
  isReplaying?: boolean;
  /** Shared time-scale group for multi-chart layouts. */
  syncGroupId?: string;
  /** Set while bar replay waits for a starting bar. */
  onPickBar?: (time: number) => void;
  /** Touch: the bar under the selection line, started by the replay bar. */
  onAimBar?: (time: number) => void;
}

// ── Chart interaction handlers ───────────────────────────────────────────────

// Crosshair left the series — restore the legend to the latest live bar exactly
// once so it doesn't stay frozen on the last hovered candle.
function restoreLegendOnLeave(
  restored: Ref<boolean>,
  lastCandle: Ref<CandlestickData<Time> | null>,
  legendVol: Ref<number>,
  setLegend: Dispatch<SetStateAction<OhlcvLegend | null>>,
): void {
  if (!restored.current && lastCandle.current) {
    setLegend(candleToLegend(lastCandle.current, legendVol.current));
  }
  restored.current = true;
}

// ═══════════════════════════════════════════════════════════
// CHART PANEL (lightweight-charts)
// ═══════════════════════════════════════════════════════════

const CROSSHAIR_STYLES: Record<string, LineStyle> = {
  large: LineStyle.LargeDashed,
  dashed: LineStyle.Dashed,
  dotted: LineStyle.Dotted,
  solid: LineStyle.Solid,
};

export function ChartPanel({
  candles,
  selectedSymbol,
  timeframe,
  isDark,
  activeIndicators,
  drawingTool,
  drawings,
  onAddDrawing,
  onUpdateDrawing,
  onRemoveDrawing,
  onDrawingComplete,
  onDrawingToolSelect,
  onUndoDrawing,
  onRedoDrawing,
  magnetMode = "none",
  stayInDrawingMode = false,
  positions,
  orders,
  tick,
  liveCandle,
  pipDigits,
  symbolInfo,
  onModifyPosition,
  replayTradeEvents,
  activePlugins = [],
  onTogglePlugin,
  accountEquity = 0,
  accountId,
  onQuickOrder,
  onClearDrawings,
  onClearIndicators,
  isReplaying = false,
  syncGroupId,
  onPickBar,
  onAimBar,
}: ChartPanelProps) {
  const queryClient = useQueryClient();
  const lastGapRefetchAtRef = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);

  // Scroll-triggered historical extension — older bars prepended as the user
  // scrolls left past what the initial deep-fetch already loaded.
  const [historicalExtra, setHistoricalExtra] = useState<{ view: string; bars: Candle[] }>({
    view: `${selectedSymbol}:${timeframe}`,
    bars: [],
  });
  const loadMoreRef = useRef<LoadMoreState>({
    loading: false,
    noMoreData: false,
    lastFetchedBeforeMs: 0,
    fetchFromMs: 0,
    emptyWindows: 0,
  });
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const priceLineRef = useRef<IPriceLine[]>([]);
  const drawingManagerRef = useRef<DrawingToolsManager | null>(null);
  // Current timeframe mirrored in a ref so the persistent chart's history
  // loader always fetches the active TF (the chart is no longer recreated on
  // TF change — see the TF-change effect below).
  const timeframeRef = useRef(timeframe);
  const chartPluginsRef = useRef<ISeriesPrimitive<Time>[]>([]);
  const bidLineRef = useRef<IPriceLine | null>(null);
  const askLineRef = useRef<IPriceLine | null>(null);

  // ── SL/TP drag-to-edit state ──
  const slTpLinesRef = useRef<SlTpMap>(new Map());

  // Increments every time the chart instance is (re)created. Hooks that bind
  // DOM/series listeners (SL/TP drag, challenge levels) depend on this so they
  // re-bind against the live chart — without it they'd capture null refs on
  // mount (the create-effect runs after them) and never attach.
  const [chartEpoch, setChartEpoch] = useState(0);
  const [chartApi, setChartApi] = useState<{ chart: IChartApi; series: ISeriesApi<"Candlestick"> } | null>(null);

  // OHLCV legend state
  const [legend, setLegend] = useState<OhlcvLegend | null>(null);
  // True once the legend has been restored to the latest bar after the crosshair
  // left the series — prevents re-setting (and re-rendering) on every off-series
  // mouse move while the cursor sits outside the plotted data.
  const legendRestoredRef = useRef(true);

  const chartPrefs = useChartPreferences();
  // Theme palette with the user's Chart Settings color overrides applied.
  // Everything downstream (chart options, bid/ask lines, position overlays,
  // volume bars) reads from this merged object.
  const colors = useMemo(
    () => mergeChartColors(isDark ? CHART_COLORS.dark : CHART_COLORS.light, chartPrefs),
    [isDark, chartPrefs],
  );

  // Scroll-loaded history is tagged with the view it belongs to, so a symbol
  // or timeframe change drops it during render rather than from a reset effect
  // — stale out-of-range candles can never be mixed into the new view, not even
  // for one frame. The imperative loader state is reset in the same effect that
  // rebuilds the loader (below).
  useEffect(() => {
    // Async so the mutation happens after commit rather than in the body.
    const id = setTimeout(() => {
      loadMoreRef.current = {
        loading: false,
        noMoreData: false,
        lastFetchedBeforeMs: 0,
        fetchFromMs: 0,
        emptyWindows: 0,
      };
      lastGapRefetchAtRef.current = 0;
    }, 0);
    return () => clearTimeout(id);
  }, [selectedSymbol, timeframe]);

  // ── Drawing selection (floating toolbar / settings dialog / object tree) ──
  const [selectedDrawingIds, setSelectedDrawingIds] = useState<string[]>([]);
  const [showDrawingSettings, setShowDrawingSettings] = useState(false);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [showObjectTree, setShowObjectTree] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  // ── Chart-wide context menu + settings dialog ──
  // When a right-click lands on a drawing the DrawingToolsManager opens the
  // drawing menu and sets this flag synchronously (native listeners fire before
  // React's delegated onContextMenu), so the chart menu stays closed.
  const drawingMenuOpenedRef = useRef(false);
  const [chartMenu, setChartMenu] = useState<{ x: number; y: number; price: number | null } | null>(
    null,
  );
  const [showChartSettings, setShowChartSettings] = useState(false);
  // The style toolbar / settings dialog only apply to a single selection.
  const selectedDrawing = useMemo(
    () =>
      selectedDrawingIds.length === 1
        ? (drawings.find((d) => d.id === selectedDrawingIds[0]) ?? null)
        : null,
    [drawings, selectedDrawingIds],
  );
  const editingText = drawings.find((d) => d.id === editingTextId) ?? null;

  // Drawings actually shown on this chart: not hidden, and either visible on
  // all timeframes or scoped to the current one.
  const visibleDrawings = useMemo(
    () => drawings.filter((d) => !d.hidden && (d.visibility !== "tf" || d.createdTf === timeframe)),
    [drawings, timeframe],
  );

  // Stable refs so the chart-create effect doesn't re-run on every parent render
  // when these props are unstable (e.g. inline onAddDrawing).
  const drawingToolRef = useRef(drawingTool);
  const drawingsRef = useRef(visibleDrawings);
  const magnetRef = useRef(magnetMode);
  const stayInModeRef = useRef(stayInDrawingMode);
  const accountEquityRef = useRef(accountEquity);
  const styleDefaultsRef = useRef(getStyleDefaults());
  const onAddDrawingRef = useRef(onAddDrawing);
  const onUpdateDrawingRef = useRef(onUpdateDrawing);
  const onRemoveDrawingRef = useRef(onRemoveDrawing);
  const onDrawingCompleteRef = useRef(onDrawingComplete);
  const onDrawingToolSelectRef = useRef(onDrawingToolSelect);
  const onUndoDrawingRef = useRef(onUndoDrawing);
  const onRedoDrawingRef = useRef(onRedoDrawing);
  useEffect(() => {
    drawingToolRef.current = drawingTool;
    drawingManagerRef.current?.setTool(drawingTool);
  }, [drawingTool]);
  useEffect(() => {
    drawingsRef.current = visibleDrawings;
    drawingManagerRef.current?.setDrawings(visibleDrawings);
  }, [visibleDrawings]);
  useEffect(() => {
    magnetRef.current = magnetMode;
    drawingManagerRef.current?.setMagnetMode(magnetMode);
  }, [magnetMode]);
  useEffect(() => {
    accountEquityRef.current = accountEquity;
    drawingManagerRef.current?.setAccountEquity(accountEquity);
  }, [accountEquity]);
  useEffect(() => {
    const refresh = () => {
      styleDefaultsRef.current = getStyleDefaults();
      drawingManagerRef.current?.setStyleDefaults(styleDefaultsRef.current);
    };
    window.addEventListener(DRAWING_STYLES_EVENT, refresh);
    return () => window.removeEventListener(DRAWING_STYLES_EVENT, refresh);
  }, []);
  useEffect(() => {
    stayInModeRef.current = stayInDrawingMode;
    drawingManagerRef.current?.setStayInDrawingMode(stayInDrawingMode);
  }, [stayInDrawingMode]);
  useEffect(() => {
    onAddDrawingRef.current = onAddDrawing;
    onUpdateDrawingRef.current = onUpdateDrawing;
    onRemoveDrawingRef.current = onRemoveDrawing;
    onDrawingCompleteRef.current = onDrawingComplete;
    onDrawingToolSelectRef.current = onDrawingToolSelect;
    onUndoDrawingRef.current = onUndoDrawing;
    onRedoDrawingRef.current = onRedoDrawing;
  });

  // Clone the selected drawing, offset 5 bars right so the copy is visible.
  const handleCloneDrawing = useCallback(() => {
    const d = selectedDrawing;
    if (!d) return;
    const offsetSec = (intervalMs(timeframe) / 1000) * 5;
    onAddDrawing({
      ...d,
      id: crypto.randomUUID(),
      time: d.time != null ? d.time + offsetSec : undefined,
      time2: d.time2 != null ? d.time2 + offsetSec : undefined,
    });
  }, [selectedDrawing, timeframe, onAddDrawing]);

  // Z-order: bring to front = above the current max, send to back = below min.
  const handleReorderDrawing = useCallback(
    (d: DrawingLine, dir: "front" | "back") => {
      const zs = drawings.map((x) => x.zIndex ?? 0);
      const zIndex = dir === "front" ? Math.max(...zs, 0) + 1 : Math.min(...zs, 0) - 1;
      onUpdateDrawing?.({ ...d, zIndex });
    },
    [drawings, onUpdateDrawing],
  );

  // Object-tree row click → select on the chart (no-op for drawings that are
  // hidden or scoped off this timeframe, since the manager doesn't know them).
  const handleObjectTreeSelect = useCallback((d: DrawingLine) => {
    drawingManagerRef.current?.setSelection([d.id]);
  }, []);

  // ── Extracted hooks ────────────────────────────────────────
  // Merge scroll-loaded historical extension (older) with the live data (newer).
  // useChartData deduplicates by timestamp, so overlap is safe.
  const allCandles = useMemo(() => {
    // Bars loaded for a different symbol/timeframe are discarded during render,
    // so a view switch can never mix stale out-of-range candles into the chart.
    const extra =
      historicalExtra.view === `${selectedSymbol}:${timeframe}` ? historicalExtra.bars : [];
    return extra.length === 0 ? candles : [...extra, ...candles];
  }, [historicalExtra, candles, selectedSymbol, timeframe]);
  const { chartData, volumeData } = useChartData(allCandles, colors);


  const dragPrice = useSlTpDrag(
    containerRef,
    chartRef,
    candleSeriesRef,
    slTpLinesRef,
    drawingTool,
    onModifyPosition,
    pipDigits,
    symbolInfo,
    chartEpoch,
  );

  // ── Challenge-aware rule levels (daily loss / max DD / profit target) ──
  const challengeFlags = useMemo(
    () => ({
      enabled: chartPrefs.challengeOverlay && !!accountId && !isHyperliquidMode(),
      dailyLoss: chartPrefs.challengeDailyLossLine,
      maxDrawdown: chartPrefs.challengeMaxDrawdownLine,
      profitTarget: chartPrefs.challengeProfitTargetLine,
    }),
    [
      chartPrefs.challengeOverlay,
      chartPrefs.challengeDailyLossLine,
      chartPrefs.challengeMaxDrawdownLine,
      chartPrefs.challengeProfitTargetLine,
      accountId,
    ],
  );
  useChallengeLevels({
    accountId,
    selectedSymbol,
    positions,
    tick,
    contractSize: symbolInfo?.contractSize || 100000,
    accountEquity,
    candleSeriesRef,
    flags: challengeFlags,
    chartEpoch,
  });

  // Right end of the crosshair line on phones: its "+" opens the chart menu, as on TradingView.
  const [plus, setPlus] = useState<{ x: number; y: number } | null>(null);

  // ── Chart context-menu actions ──
  const handleChartContextMenu = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (drawingMenuOpenedRef.current) {
      drawingMenuOpenedRef.current = false;
      return;
    }
    // A long press on a phone only brings up the crosshair; its "+" has the menu.
    if (isPhone()) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const raw = candleSeriesRef.current?.coordinateToPrice(e.clientY - rect.top);
    const price = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    setChartMenu({ x: e.clientX, y: e.clientY, price });
  }, []);

  const handleResetView = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.timeScale().resetTimeScale();
    chart.priceScale("right").applyOptions({ autoScale: true });
    chart.timeScale().scrollToRealTime();
  }, []);

  const handleCopyPrice = useCallback(
    (price: number) => {
      const text = price.toFixed(pipDigits);
      void navigator.clipboard
        ?.writeText(text)
        .then(() => toast.success("Copied", text))
        .catch(() => toast.error("Copy failed", "Clipboard unavailable"));
    },
    [pipDigits],
  );

  const handleAddAlert = useCallback(
    (price: number) => {
      const rounded = parseFloat(price.toFixed(pipDigits));
      onAddDrawing({
        id: crypto.randomUUID(),
        type: "horizontal",
        price: rounded,
        color: "#f0b90b",
        alertEnabled: true,
        createdTf: timeframe,
      });
      toast.info("Alert set", `${selectedSymbol} at ${rounded}`);
    },
    [onAddDrawing, pipDigits, timeframe, selectedSymbol],
  );

  // A selected drawing's toolbar would cover the replay controls.
  const picking = Boolean(onPickBar);
  useEffect(() => {
    if (picking) drawingManagerRef.current?.setSelection([]);
  }, [picking]);

  useChartCommand("settings", () => setShowChartSettings(true));
  useChartCommand("object-tree", () => setShowObjectTree(true));
  useChartCommand("screenshot", () => {
    const chart = chartRef.current;
    if (chart) saveChartImage(chart, `${selectedSymbol}-${timeframe}`).catch(() => toast.error("Ekran görüntüsü alınamadı", selectedSymbol));
  });

  useEffect(() => {
    const chart = chartRef.current;
    // A finger is too blunt to start replay on a tap; ReplayPicker handles touch.
    if (!chart || !onPickBar || window.matchMedia?.("(pointer: coarse)").matches) return;
    const click = (param: { time?: Time }) => {
      if (typeof param.time === "number") onPickBar(param.time);
    };
    chart.subscribeClick(click);
    return () => chart.unsubscribeClick(click);
  }, [onPickBar, chartEpoch]);

  useChartStyleSeries(chartRef, candleSeriesRef, chartEpoch, colors, chartPrefs);

  useIndicators(chartRef, candleSeriesRef, chartData, activeIndicators, isDark);

  // ── Replay trade event markers ─────────────────────────────
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series || !replayTradeEvents || replayTradeEvents.length === 0) return;
    const markers: SeriesMarker<Time>[] = [];
    for (const ev of replayTradeEvents) {
      const marker = buildReplayMarker(ev, timeframe);
      if (marker) markers.push(marker);
    }
    // lightweight-charts requires markers sorted by time ascending
    markers.sort((a, b) => (a.time as number) - (b.time as number));
    const plugin = createSeriesMarkers(series, markers);
    return () => {
      try {
        plugin.detach();
      } catch {
        /* the chart is already gone */
      }
    };
  }, [replayTradeEvents, timeframe]);

  // ── Create / destroy the chart instance ────────────────────
  useEffect(() => {
    if (!containerRef.current) return;

    const minMove = getMinMove(pipDigits);

    // As on TradingView's phone chart: long, light dashes that stay readable under a finger.
    const bright = colors.crosshair === CHART_COLORS.dark.crosshair ? "#B2B5BE" : colors.crosshair === CHART_COLORS.light.crosshair ? "#6A6D78" : colors.crosshair;
    const crosshairLine = isPhone() ? { color: bright, style: LineStyle.LargeDashed } : { color: colors.crosshair, style: LineStyle.Dashed };
    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: colors.background },
        textColor: colors.text,
        fontFamily: "'JetBrains Mono', 'SF Mono', 'Fira Code', 'Cascadia Code', monospace",
        fontSize: window.matchMedia?.("(max-width: 767px)").matches ? 10 : 11,
      },
      grid: {
        vertLines: { color: colors.grid, style: LineStyle.Solid },
        horzLines: { color: colors.grid, style: LineStyle.Solid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: crosshairLine.color,
          width: 1,
          style: crosshairLine.style,
          labelBackgroundColor: "#363a45",
          labelVisible: true,
        },
        horzLine: {
          color: crosshairLine.color,
          width: 1,
          style: crosshairLine.style,
          labelBackgroundColor: "#363a45",
          labelVisible: true,
        },
      },
      rightPriceScale: {
        borderColor: colors.grid,
        scaleMargins: { top: 0.06, bottom: 0.18 },
        autoScale: true,
        alignLabels: true,
        borderVisible: true,
        entireTextOnly: false,
        ticksVisible: true,
        // Phones size the axis to its labels, so short prices leave more room for candles.
        minimumWidth: window.matchMedia?.("(max-width: 767px)").matches ? 0 : 80,
      },
      localization: { timeFormatter: chartTimeFormatters(intervalMs(timeframeRef.current)).timeFormatter },
      timeScale: {
        tickMarkFormatter: chartTimeFormatters(intervalMs(timeframeRef.current)).tickMarkFormatter,
        borderColor: colors.grid,
        timeVisible: true,
        secondsVisible: timeframeRef.current === "1m",
        rightOffset: timeframeRef.current === "1m" ? 10 : 6,
        minBarSpacing: 0.5,
        fixLeftEdge: false,
        fixRightEdge: false,
        borderVisible: true,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
      },
    });

    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "rgba(0,0,0,0)", // AXIN: hollow rising candles
      downColor: colors.down,
      borderUpColor: colors.up,
      borderDownColor: colors.down,
      wickUpColor: colors.up,
      wickDownColor: colors.down,
      priceFormat: {
        type: "price",
        precision: pipDigits,
        minMove,
      },
      // The axis labels are drawn by attachLastPrice.
      lastValueVisible: false,
      priceLineVisible: true,
      priceLineWidth: 1,
      priceLineColor: "",
      priceLineStyle: LineStyle.Dotted,
    });
    candleSeriesRef.current = candleSeries;

    // Volume histogram at the bottom of the chart
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      // Without these the hidden volume scale leaves a stray "0" tag on the axis.
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.85, bottom: 0 },
    });
    volumeSeriesRef.current = volumeSeries;

    // Subscribe to crosshair move for OHLCV legend
    chart.subscribeCrosshairMove((param) => {
      if (isPhone()) setPlus(param.point && !param.paneIndex ? { x: chart.timeScale().width(), y: param.point.y } : null);
      if (!param?.time) {
        restoreLegendOnLeave(legendRestoredRef, lastCandleRef, legendVolRef, setLegend);
        return;
      }
      legendRestoredRef.current = false;
      const data = param.seriesData.get(candleSeries) as CandlestickData<Time> | undefined;
      if (data) {
        const vol = param.seriesData.get(volumeSeries) as HistogramData<Time> | undefined;
        setLegend(candleToLegend(data, vol?.value || 0));
      }
    });

    // Handle resize
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.applyOptions({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    ro.observe(containerRef.current);

    // Interactive drawing layer (place / preview / select / drag / delete) —
    // callbacks go through refs so the create-effect doesn't depend on them.
    const drawingManager = new DrawingToolsManager({
      chart,
      series: candleSeries,
      container: containerRef.current,
      intervalSec: intervalMs(timeframeRef.current) / 1000,
      timeframe: timeframeRef.current,
      accountEquity: accountEquityRef.current,
      callbacks: {
        onAdd: (d) => onAddDrawingRef.current(d),
        onUpdate: (d) => onUpdateDrawingRef.current?.(d),
        onRemove: (id) => onRemoveDrawingRef.current?.(id),
        onToolFinished: () => onDrawingCompleteRef.current?.(),
        onSelectionChange: (ids) => {
          setSelectedDrawingIds(ids);
          setShowDrawingSettings(false);
        },
        onRequestSettings: (id) => {
          setSelectedDrawingIds([id]);
          setShowDrawingSettings(true);
        },
        onEditText: (id) => setEditingTextId(id),
        onContextMenu: (id, clientX, clientY) => {
          drawingMenuOpenedRef.current = true;
          setSelectedDrawingIds([id]);
          setContextMenu({ id, x: clientX, y: clientY });
        },
        onSelectTool: (t) => onDrawingToolSelectRef.current?.(t),
        onUndo: () => onUndoDrawingRef.current?.(),
        onRedo: () => onRedoDrawingRef.current?.(),
      },
    });
    drawingManager.setDrawings(drawingsRef.current);
    drawingManager.setTool(drawingToolRef.current);
    drawingManager.setMagnetMode(magnetRef.current);
    drawingManager.setStyleDefaults(styleDefaultsRef.current);
    drawingManager.setStayInDrawingMode(stayInModeRef.current);
    drawingManagerRef.current = drawingManager;

    // Subscribe to time-scale scrolling so we can load older bars when the
    // user scrolls past the leftmost loaded candle (infinite history pattern).
    // `historyLoadCancelled` guards against a stale fetch resolving after a
    // symbol/timeframe/theme change: the cleanup sets it to true before
    // unsubscribing so any in-flight `onLoaded` callback is silently dropped.
    let historyLoadCancelled = false;
    const handleRangeChange = makeHistoryLoader(
      selectedSymbol,
      timeframeRef,
      candleSeriesRef,
      loadMoreRef,
      (bars) => {
        if (historyLoadCancelled) return;
        const view = `${selectedSymbol}:${timeframeRef.current}`;
        setHistoricalExtra((prev) =>
          prev.view === view
            ? { view, bars: [...bars, ...prev.bars] }
            : { view, bars: [...bars] },
        );
      },
    );
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);

    const unregisterChartSync = syncGroupId
      ? registerChartSync(chart, syncGroupId)
      : undefined;

    // Signal listener-binding hooks that a live chart instance now exists.
    setChartEpoch((e) => e + 1);
    setChartApi({ chart, series: candleSeries });

    return () => {
      historyLoadCancelled = true;
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
      unregisterChartSync?.();
      ro.disconnect();
      drawingManager.destroy();
      drawingManagerRef.current = null;
      setSelectedDrawingIds([]);
      setShowDrawingSettings(false);
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      bidLineRef.current = null;
      askLineRef.current = null;
      chartPluginsRef.current = [];
      // Clear per-chart state so it doesn't bleed into the recreated chart
      // (theme toggle also destroys/recreates the chart instance).
      lastCandleRef.current = null;
      legendVolRef.current = 0;
      liveCandleTsRef.current = 0;
      loadMoreRef.current = {
        loading: false,
        noMoreData: false,
        emptyWindows: 0,
        lastFetchedBeforeMs: 0,
        fetchFromMs: 0,
      };
      lastGapRefetchAtRef.current = 0;
    };
  }, [
    isDark,
    pipDigits,
    colors.background,
    colors.text,
    colors.grid,
    colors.crosshair,
    colors.watermark,
    colors.up,
    colors.down,
    selectedSymbol,
    syncGroupId,
  ]); // Re-create on theme / precision / symbol / sync group change — NOT timeframe (the
  // chart persists across TF switches so drawings never blink out; the
  // TF-change effect below updates the live state in place, TradingView-style).

  // Update watermark text when symbol changes (visibility comes from settings)
  useEffect(() => {
    const pane = chartRef.current?.panes()[0];
    if (!pane) return;
    const mark = createTextWatermark(pane, {
      visible: chartPrefs.showWatermark,
      horzAlign: "center",
      vertAlign: "center",
      lines: [{ text: selectedSymbol, color: colors.watermark, fontSize: 56 }],
    });
    return () => {
      try {
        mark.detach();
      } catch {
        /* the chart is already gone */
      }
    };
  }, [selectedSymbol, colors.watermark, chartPrefs.showWatermark, chartEpoch]);

  // ── Live appearance settings (no chart recreation) ──
  useEffect(() => {
    // `colors` already carries the user's overrides (mergeChartColors).
    const up = colors.up;
    const down = colors.down;
    candleSeriesRef.current?.applyOptions({
      upColor: up,
      downColor: down,
      borderUpColor: chartPrefs.colorBorderUp || up,
      borderDownColor: chartPrefs.colorBorderDown || down,
      wickUpColor: chartPrefs.colorWickUp || up,
      wickDownColor: chartPrefs.colorWickDown || down,
      priceLineVisible: chartPrefs.showLastPriceLine,
      wickVisible: chartPrefs.showWicks,
      borderVisible: chartPrefs.showCandleBorders,
    });
  }, [
    chartPrefs.candleUpColor,
    chartPrefs.candleDownColor,
    chartPrefs.showWicks,
    chartPrefs.showCandleBorders,
    chartPrefs.colorBorderUp,
    chartPrefs.colorBorderDown,
    chartPrefs.colorWickUp,
    chartPrefs.colorWickDown,
    chartPrefs.showLastPriceLine,
    colors.up,
    colors.down,
    chartEpoch,
  ]);

  useEffect(() => {
    volumeSeriesRef.current?.applyOptions({ visible: chartPrefs.showVolumeBars });
  }, [chartPrefs.showVolumeBars, chartEpoch]);

  useEffect(() => {
    chartRef.current?.applyOptions({
      grid: {
        vertLines: { visible: chartPrefs.showGrid && chartPrefs.showGridVert },
        horzLines: { visible: chartPrefs.showGrid && chartPrefs.showGridHorz },
      },
    });
  }, [chartPrefs.showGrid, chartPrefs.showGridVert, chartPrefs.showGridHorz, chartEpoch]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const style = CROSSHAIR_STYLES[chartPrefs.crosshairStyle] ?? (isPhone() ? LineStyle.LargeDashed : LineStyle.Dashed);
    chart.applyOptions({ crosshair: { vertLine: { style }, horzLine: { style } } });
    if (chartPrefs.scaleTextSize) chart.applyOptions({ layout: { fontSize: Number(chartPrefs.scaleTextSize) } });
    else chart.applyOptions({ layout: { fontSize: window.matchMedia?.("(max-width: 767px)").matches ? 10 : 11 } });
    chart.priceScale("right").applyOptions({
      invertScale: chartPrefs.invertScale,
      scaleMargins: { top: Number(chartPrefs.marginTop || 6) / 100, bottom: Number(chartPrefs.marginBottom || 18) / 100 },
    });
  }, [chartPrefs.crosshairStyle, chartPrefs.scaleTextSize, chartPrefs.invertScale, chartPrefs.marginTop, chartPrefs.marginBottom, chartEpoch]);

  useEffect(() => {
    if (chartPrefs.rightOffset) chartRef.current?.timeScale().applyOptions({ rightOffset: Number(chartPrefs.rightOffset) });
  }, [chartPrefs.rightOffset, timeframe, chartEpoch]);

  // Timeframe change — the chart instance is NOT recreated (so drawings stay
  // attached); instead we update the persistent chart's options and re-point
  // the drawing manager's interval/createdTf at the new TF in place.
  useEffect(() => {
    timeframeRef.current = timeframe;
    chartRef.current?.applyOptions({
      localization: { timeFormatter: chartTimeFormatters(intervalMs(timeframe)).timeFormatter },
      timeScale: {
        tickMarkFormatter: chartTimeFormatters(intervalMs(timeframe)).tickMarkFormatter,
        secondsVisible: timeframe === "1m",
        rightOffset: timeframe === "1m" ? 10 : 6,
        minBarSpacing: 0.5,
      },
    });
    drawingManagerRef.current?.updateTimeframe(
      timeframe,
      intervalMs(timeframe) / 1000,
    );
  }, [timeframe]);

  // ── Refs for smooth real-time streaming ────────────────
  const lastCandleRef = useRef<CandlestickData<Time> | null>(null);
  const lastLoadKeyRef = useRef<string>("");
  const latestLiveCandleRef = useRef<typeof liveCandle | undefined>(undefined);
  // Authoritative server candle timestamp, normalised to unix MILLISECONDS —
  // used to ignore ticks that pre-date the latest server CandleUpdate (those can
  // pollute H/L after a WS flush delivers a buffered tick *after* its
  // corresponding aggregated candle). Stored in ms so the tick guard compares
  // like-for-like regardless of whether the server emits seconds or ms.
  const liveCandleTsRef = useRef<number>(0);
  // Last known volume — needed to keep the volume bar coloured during tick
  // smoothing without overwriting the value with 0.
  const legendVolRef = useRef<number>(0);

  // Bundle the refs/config the real-time helpers need. Memoised so the live
  // effects can depend on `makeRtCtx` directly — it changes identity exactly when
  // colors / timeframe / symbol / queryClient change, so re-run timing matches
  // listing those values individually (refs and setLegend are stable).
  const makeRtCtx = useCallback(
    (series: ISeriesApi<"Candlestick">): RtCtx => ({
      series,
      volume: volumeSeriesRef.current,
      lastCandle: lastCandleRef,
      liveCandleTs: liveCandleTsRef,
      legendVol: legendVolRef,
      gapAt: lastGapRefetchAtRef,
      bidLine: bidLineRef,
      askLine: askLineRef,
      colors,
      timeframe,
      symbol: selectedSymbol,
      qc: queryClient,
      setLegend,
    }),
    [colors, timeframe, selectedSymbol, queryClient],
  );

  // Keep latest live candle in a ref (avoids stale closure in setData effect)
  useEffect(() => {
    latestLiveCandleRef.current = liveCandle;
  }, [liveCandle]);

  // Update candle data from server (historical fetch / periodic sync)
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    if (chartData.length === 0) {
      // Still loading another view: better an empty chart than the old one's bars.
      if (lastLoadKeyRef.current && lastLoadKeyRef.current !== `${selectedSymbol}:${timeframe}`) {
        lastLoadKeyRef.current = "";
        // Bookkeeping for the chart instance, as below.
        // eslint-disable-next-line react-hooks/immutability
        lastCandleRef.current = null;
        series.setData([]);
        volumeSeriesRef.current?.setData([]);
      }
      return;
    }
    const ctx = makeRtCtx(series);
    const loadKey = `${selectedSymbol}:${timeframe}`;
    const isNewChart = lastLoadKeyRef.current !== loadKey;

    series.setData(chartData);
    volumeSeriesRef.current?.setData(volumeData);
    // These two refs are bookkeeping for the lightweight-charts instance — the
    // external system this effect synchronises — not render state. The React
    // Compiler rule cannot tell the difference, and restructuring the real-time
    // sync around it would buy nothing but risk.
    lastCandleRef.current = chartData[chartData.length - 1] ?? null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLegend(legendFromSeries(chartData, volumeData));

    const buffered = latestLiveCandleRef.current;
    if (!isNewChart) {
      // Periodic refetch — preserve viewport, re-apply latest live data.
      reapplyLive(buffered, ctx);
      return;
    }

    scrollOrFit(chartRef.current, chartData.length);
    lastLoadKeyRef.current = loadKey;
    // eslint-disable-next-line react-hooks/immutability
    liveCandleTsRef.current = 0;
    replayBufferedLive(buffered, chartData, ctx);
    return scheduleStaleRefetch(chartData, ctx);
  }, [chartData, volumeData, selectedSymbol, timeframe, makeRtCtx]);

  // ── Real-time candle updates ──────────────────────────

  // Primary: server-aggregated CandleUpdate events (OHLCV from candle aggregator).
  // No client-side throttle — the WS layer already batches at ~50ms; throttling
  // again here just adds latency without reducing render work (lightweight-charts
  // batches DOM writes internally and series.update is O(1)). The guard below
  // skips painting until history exists so a live WS candle can't render alone.
  // A feed with candle streams owns the live bar; each chart asks for its own.
  // `tick` is withheld during replay, which must not receive live bars either.
  const feedOwnsBar = hasAdapter() && Boolean(getAdapter().marketData.subscribeCandles);
  const live = tick !== undefined;
  const streamed = useTradingStore((s) => (feedOwnsBar && live ? s.liveCandleUpdates[`${selectedSymbol}:${timeframe}`] : undefined));
  useEffect(() => {
    if (!feedOwnsBar || !live) return;
    return getAdapter().marketData.subscribeCandles!(selectedSymbol, timeframe);
  }, [feedOwnsBar, live, selectedSymbol, timeframe]);
  const serverCandle = feedOwnsBar ? streamed : liveCandle;
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series || !serverCandle || !lastCandleRef.current) return;
    applyServerCandle(serverCandle, makeRtCtx(series));
  }, [serverCandle, makeRtCtx]);

  // Secondary: tick-based smoothing between server CandleUpdate pulses.
  // Server CandleUpdate is authoritative — when it arrives next it will
  // overwrite this tick-merged bar via series.update.
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series || !tick || feedOwnsBar) return;
    applyTick(tick, makeRtCtx(series));
  }, [tick, makeRtCtx, feedOwnsBar]);

  // ── Line-cross price alerts (client-side, in-session) ──────────
  // Fire a toast + beep when the live mid price crosses an alert-enabled
  // horizontal line or trendline. Drawings are read from a ref so this runs
  // only on tick changes.
  const alertMidRef = useRef<number | null>(null);
  const alertFiredRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    if (!tick) return;
    const mid = (tick.bid + tick.ask) / 2;
    const prev = alertMidRef.current;
    alertMidRef.current = mid;
    if (prev === null) return;
    const nowSec = Math.floor(tick.timestamp / 1000);
    const crossed = detectCrossings(drawingsRef.current, prev, mid, nowSec, alertFiredRef.current);
    for (const d of crossed) {
      toast.info(
        "Price alert",
        d.alertMessage ?? `${selectedSymbol} crossed your ${d.type} @ ${mid.toFixed(pipDigits)}`,
      );
      playAlertBeep();
    }
  }, [tick, selectedSymbol, pipDigits]);

  // ── Staleness watchdog ────────────────────────────────────────
  // Guards against the case where CandleUpdates stop arriving entirely
  // (data-provider disconnect, aggregator restart). Both the live-candle and
  // tick effects only run when their props change, so this interval is the
  // only recovery path when neither prop is updating.
  useEffect(() => {
    // Replay shows a historical slice — its last bar is hours or days old by
    // design, so the staleness check would fire a refetch loop. Skip it.
    if (isReplaying) return;
    const intervalSec = intervalMs(timeframe) / 1000;
    const id = setInterval(() => {
      if (!lastCandleRef.current) return;
      const staleSec = Date.now() / 1000 - (lastCandleRef.current.time as number);
      if (staleSec < intervalSec * 2) return;
      requestGapRefetch(lastGapRefetchAtRef, queryClient, selectedSymbol, timeframe);
    }, 30_000);
    return () => clearInterval(id);
  }, [selectedSymbol, timeframe, queryClient, isReplaying]);

  // ── Chart plugin overlays ──────────────────────────────────
  // Re-runs when active plugins change or the chart is recreated (isDark /
  // symbol / timeframe), so primitives are always attached to the live series.
  const symbolCategory = symbolInfo?.category;
  useEffect(() => {
    if (!candleSeriesRef.current) return;
    const series = candleSeriesRef.current;
    detachPlugins(series, chartPluginsRef.current);
    chartPluginsRef.current = [];
    attachPlugins(
      series,
      activePlugins,
      { isDark, timeframe, symbolCategory },
      chartPluginsRef.current,
    );
  }, [activePlugins, isDark, selectedSymbol, timeframe, symbolCategory]);

  // ── Last price and time left in the bar ────────────────────
  // The price tag keeps the theme's own green and red, whatever colour the candles are given.
  const tag = isDark ? CHART_COLORS.dark : CHART_COLORS.light;
  const lastPriceRef = useRef({ timeframe, up: tag.up, down: tag.down, showCountdown: true });
  useEffect(() => {
    lastPriceRef.current = { timeframe, up: tag.up, down: tag.down, showCountdown: chartPrefs.showCountdown && !isReplaying };
  }, [timeframe, tag.up, tag.down, chartPrefs.showCountdown, isReplaying]);
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    return attachLastPrice(series, () => ({ ...lastPriceRef.current, bar: lastCandleRef.current }));
  }, [chartEpoch]);

  // ── Optional bid/ask price lines (off unless asked for) ──────────────────────
  // applyBidAskLines moves the existing price lines in-place (applyOptions) or
  // creates them — remove+create would force two full chart redraws per tick.
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    applyBidAskLines(
      tick,
      { showBidLine: chartPrefs.showBidLine, showAskLine: chartPrefs.showAskLine },
      makeRtCtx(series),
    );
  }, [tick, chartPrefs.showBidLine, chartPrefs.showAskLine, makeRtCtx]);

  // ── Position/order overlays ────────────────────────────────
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    const lines = priceLineRef.current;
    clearPriceLines(series, lines);
    priceLineRef.current = [];
    slTpLinesRef.current.clear();
    if (!chartPrefs.overlayPositionsOnChart) return;

    const opts: OverlayOpts = {
      symbol: selectedSymbol,
      colors,
      contractSize: symbolInfo?.contractSize || 100000,
    };
    for (const pos of positions) {
      addPositionOverlay(series, pos, opts, priceLineRef.current, slTpLinesRef.current);
    }
    for (const ord of orders) {
      addOrderOverlay(series, ord, selectedSymbol, colors.orderLine, priceLineRef.current);
    }
  }, [
    positions,
    orders,
    selectedSymbol,
    chartData,
    symbolInfo,
    colors,
    chartPrefs.overlayPositionsOnChart,
  ]);

  return (
    <div className="relative w-full h-full">
      {/* OHLCV Legend Overlay */}
      {!isPhone() && <ChartLegendHeader
        selectedSymbol={selectedSymbol}
        timeframe={timeframe}
        legend={legend && !chartPrefs.showVolumeBars ? { ...legend, v: 0 } : legend}
        pipDigits={pipDigits}
        showOhlcLegend={chartPrefs.showOhlcLegend}
      />}

      {isPhone() && !onPickBar && (
        <button type="button" aria-label="Grafik ayarları" onClick={() => setShowChartSettings(true)} className="absolute bottom-0 right-0 z-20 flex h-7 w-14 items-center justify-center text-muted-foreground active:text-foreground">
          <Ellipsis className="h-4 w-4" />
        </button>
      )}

      {onPickBar && chartApi && window.matchMedia?.("(pointer: coarse)").matches && (
        <ReplayPicker chart={chartApi.chart} series={chartApi.series} onAim={(time) => onAimBar?.(time)} onPick={onPickBar} />
      )}

      {/* Drag-to-edit tooltip */}
      {dragPrice && (
        <div
          className="absolute left-1/2 -translate-x-1/2 z-20 pointer-events-none"
          style={{ top: dragPrice.y - 32 }}
        >
          <div
            className={cn(
              "px-2 py-1 rounded text-[11px] font-mono font-bold shadow-lg border",
              dragPrice.field === "TP"
                ? "bg-[#0ecb81]/20 text-[#0ecb81] border-[#0ecb81]/40"
                : "bg-[#f6465d]/20 text-[#f6465d] border-[#f6465d]/40",
            )}
          >
            {dragPrice.field} → {dragPrice.price.toFixed(pipDigits)}
            <span
              className={dragPrice.pnlUsd >= 0 ? "ml-1.5 text-[#0ecb81]" : "ml-1.5 text-[#f6465d]"}
            >
              {dragPrice.pnlUsd >= 0 ? "+" : ""}${dragPrice.pnlUsd.toFixed(2)}
            </span>
          </div>
        </div>
      )}

      {chartApi && editingText && (
        <TextEditor
          key={editingText.id}
          chart={chartApi.chart}
          series={chartApi.series}
          drawing={editingText}
          timeframe={timeframe}
          onSave={(d) => onUpdateDrawing?.(d)}
          onRemove={() => onRemoveDrawing?.(editingText.id)}
          onSettings={() => {
            setSelectedDrawingIds([editingText.id]);
            setShowDrawingSettings(true);
          }}
          onClose={() => setEditingTextId(null)}
        />
      )}

      {/* Selected-drawing floating toolbar / settings dialog */}
      <DrawingOverlays
        drawing={editingText ? null : selectedDrawing}
        showSettings={showDrawingSettings}
        currentTf={timeframe}
        onUpdate={(d) => onUpdateDrawing?.(d)}
        onClone={handleCloneDrawing}
        onRemove={() => selectedDrawing && onRemoveDrawing?.(selectedDrawing.id)}
        onOpenSettings={() => setShowDrawingSettings(true)}
        onCloseSettings={() => setShowDrawingSettings(false)}
      />

      {contextMenu && selectedDrawing && (
        <DrawingContextMenu
          drawing={selectedDrawing}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          onSettings={() => setShowDrawingSettings(true)}
          onDuplicate={handleCloneDrawing}
          onReorder={(dir) => handleReorderDrawing(selectedDrawing, dir)}
          onToggleLock={() =>
            onUpdateDrawing?.({ ...selectedDrawing, locked: !selectedDrawing.locked })
          }
          onToggleAlert={() =>
            onUpdateDrawing?.({ ...selectedDrawing, alertEnabled: !selectedDrawing.alertEnabled })
          }
          onRemove={() => onRemoveDrawing?.(selectedDrawing.id)}
        />
      )}

      {/* Object tree: toggle button + panel listing every drawing on the symbol */}
      <ObjectTreeOverlay
        drawings={drawings}
        selectedIds={selectedDrawingIds}
        pipDigits={pipDigits}
        currentTf={timeframe}
        open={showObjectTree}
        onToggle={() => setShowObjectTree((v) => !v)}
        onSelect={handleObjectTreeSelect}
        onUpdate={(d) => onUpdateDrawing?.(d)}
        onRemove={(id) => onRemoveDrawing?.(id)}
        onReorder={handleReorderDrawing}
      />


      {plus && drawingTool === "none" && !onPickBar && (
        <button
          type="button"
          aria-label="Bu fiyatta seçenekler"
          style={{ left: plus.x - 28, top: plus.y - 18 }}
          className="absolute z-30 flex h-9 w-9 items-center justify-center"
          onClick={(e) => {
            const price = candleSeriesRef.current?.coordinateToPrice(plus.y);
            const rect = e.currentTarget.getBoundingClientRect();
            setChartMenu({ x: rect.left, y: rect.bottom, price: typeof price === "number" ? price : null });
          }}
        >
          {/* Backed by the chart's own colour: the line stops short of the +, with no box showing. */}
          <span className="flex h-5 w-5 items-center justify-center" style={{ background: colors.background }}>
            <Plus className="h-4 w-4 text-foreground" strokeWidth={2} />
          </span>
        </button>
      )}

      {/* Chart-wide right-click menu (TradingView-style) */}
      {chartMenu && (
        <ChartContextMenu
          x={chartMenu.x}
          y={chartMenu.y}
          price={chartMenu.price}
          pipDigits={pipDigits}
          symbol={selectedSymbol}
          tick={tick}
          drawingsCount={visibleDrawings.length}
          indicatorsCount={activeIndicators.length}
          onClose={() => {
            setChartMenu(null);
            if (isPhone()) {
              chartRef.current?.clearCrosshairPosition();
              setPlus(null);
            }
          }}
          onResetView={handleResetView}
          onCopyPrice={handleCopyPrice}
          onAddAlert={handleAddAlert}
          onQuickOrder={onQuickOrder}
          onOpenObjectTree={() => setShowObjectTree(true)}
          onRemoveAllDrawings={onClearDrawings}
          onClearIndicators={onClearIndicators}
          onOpenSettings={() => setShowChartSettings(true)}
        />
      )}

      <ChartSettingsDialog
        open={showChartSettings}
        onClose={() => setShowChartSettings(false)}
        prefs={chartPrefs}
        isDark={isDark}
        activePlugins={activePlugins}
        onTogglePlugin={onTogglePlugin}
        hasAccount={!!accountId}
      />

      {/* Chart container — cursor is managed imperatively by DrawingToolsManager */}
      <div ref={containerRef} className="w-full h-full" onContextMenu={handleChartContextMenu} />

      {/* Left vertical tool rail (TradingView-style grouped flyouts) */}
      <DrawingToolRail drawingTool={drawingTool} onDrawingTool={(t) => onDrawingToolSelect?.(t)} />
    </div>
  );
}
