import type { Position } from "../services/schemas.ts";
import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { Camera, Eraser, LayoutGrid, Layers, Rewind, Settings2 } from "lucide-react";
import { MobileWorkspaceDock } from "./trading/MobileWorkspaceDock.tsx";
import { AccountSummary } from "../components/axin/AccountSummary.tsx";
import { ThemeToggle } from "../components/axin/ThemeToggle.tsx";
import { useSavedTheme } from "../components/axin/use-saved-theme.ts";
import { CommandPalette } from "../components/axin/CommandPalette.tsx";
import { ChartActionBar } from "../components/axin/ChartActionBar.tsx";
import { sendChartCommand } from "../lib/chart-events.ts";
import { useBarReplay } from "./trading/use-bar-replay.ts";
import { NewsFeed as MarketNewsFeed } from "../components/TradingPowerFeatures.tsx";
import { TradingViewTechnicalAnalysis } from "../components/TradingViewWidgets.tsx";
import type { IndicatorType } from "../lib/indicators.ts";
import { safeStorage } from "../lib/safe-storage.ts";
import { updateChartPreferences } from "../hooks/useChartPreferences.ts";
import { useTradingStore } from "../services/store.tsx";
import { useTerminal } from "../terminal/use-terminal.ts";
import { BottomPanel } from "./trading/BottomPanel.tsx";
import { ChartWorkspace } from "./trading/ChartWorkspace.tsx";
import { loadLayout, type ChartLayout } from "./trading/workspace-layout.ts";
import { ChartToolbar } from "./trading/ChartToolbar.tsx";
import { REPLAY_ENABLED } from "./trading/constants.ts";
import { MarketClosedBanner } from "./trading/MarketClosedBanner.tsx";
import { OrderPanel } from "./trading/OrderPanel.tsx";
import { ReplayScrubber } from "./trading/ReplayScrubber.tsx";
import { WatchlistPanel } from "./trading/WatchlistPanel.tsx";
import { isHyperliquidMode } from "../hyperliquid/ui/mode.ts";

/**
 * The default terminal layout.
 *
 * All shared state comes from `<TerminalProvider>` (see src/terminal/context)
 * — this component only arranges the panels and owns the layout: panel sizes,
 * which tab is open, what is visible. Applications that want a different
 * arrangement compose the panels from `src/terminal/panels.tsx` instead of
 * modifying this file.
 */

export function TradingPage() {
  // Shared terminal state lives in <TerminalProvider>; this component is the
  // default layout on top of it. Panel sizes, tab selection and visibility are
  // layout concerns, so they stay here.
  const {
    selectedSymbol,
    setSelectedSymbol,
    symbols,
    symbolInfo,
    pipDigits,
    tick,
    isDark,
    timeframe,
    setTimeframe: handleTimeframeChange,
    candles,
    liveCandle,
    replayCandles,
    replayTradeEvents,
    isReplaying,
    chartPrefs,
    activeIndicators,
    toggleIndicator,
    clearIndicators: handleClearIndicators,
    activePlugins,
    togglePlugin: handleTogglePlugin,
    setPlugins: handleSetPlugins,
    cycleMagnetMode,
    drawingTool,
    setDrawingTool,
    drawings,
    addDrawing,
    updateDrawing,
    removeDrawing,
    clearDrawings,
    undoDrawing,
    redoDrawing,
    activeAccountId,
    account,
    positions,
    orders,
    chartPositions,
    chartOrders,
    isFeedConnected,
    oneClick,
    toggleOneClick,
    soundMuted,
    toggleSoundMute,
    onOrderSuccess,
    requestOrderConfirmation: setConfirmOrder,
    quickOrder: handleQuickOrder,
    modifyPositionLevels: handleChartModifyPosition,
    editPosition: setModifyingPosition,
    editOrder: setModifyingOrder,
    journalEntries,
    journalLoading,
    createJournal,
    updateJournal,
    deleteJournal,
  } = useTerminal();

  useSavedTheme();
  const barReplay = useBarReplay(candles ?? [], `${selectedSymbol}:${timeframe}`, symbolInfo?.contractSize || 1);
  const replaying = barReplay.candles != null;
  // The practice position is drawn like a real one; live positions and orders are hidden meanwhile.
  const replayPositions = useMemo<Position[]>(() => {
    const held = barReplay.position;
    if (!held) return [];
    return [{
      id: "replay", symbolName: selectedSymbol, side: held.quantity > 0 ? "LONG" : "SHORT",
      quantity: Math.abs(held.quantity), entryPrice: held.entry,
    } as Position];
  }, [barReplay.position, selectedSymbol]);
  const [chartLayout, setChartLayout] = useState<ChartLayout>(loadLayout);

  // ── Layout state ──
  const [portfolioTab, setPortfolioTab] = useState<"positions" | "orders" | "history">("positions");
  const [showIndicatorMenu, setShowIndicatorMenu] = useState(false);
  const [bottomTab, setBottomTab] = useState<
    "positions" | "orders" | "history" | "journal" | "calendar" | "news" | "script" | "strategy"
  >("positions");
  const [rightPanel, setRightPanel] = useState<
    "order" | "watchlist" | "news" | "tv-analysis"
  >("order");
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((v) => !v); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ── Vertical resize: chart vs bottom panel ──
  const [bottomPanelHeight, setBottomPanelHeight] = useState(() => {
    const saved = safeStorage.getItem("bottomPanelHeight");
    return saved ? parseInt(saved, 10) : 180;
  });
  const handleBottomTabChange = useCallback((nextTab: typeof bottomTab) => {
    setBottomTab(nextTab);
    if (nextTab === "strategy") {
      setBottomPanelHeight((height) => {
        const expanded = Math.max(height, 420);
        safeStorage.setItem("bottomPanelHeight", String(expanded));
        return expanded;
      });
    }
  }, []);
  const resizingRef = useRef(false);
  const resizeStartY = useRef(0);
  const resizeStartH = useRef(0);

  const handleResizeStart = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      e.preventDefault();
      resizingRef.current = true;
      const clientY = "touches" in e ? e.touches[0]!.clientY : e.clientY;
      resizeStartY.current = clientY;
      resizeStartH.current = bottomPanelHeight;

      const onMove = (ev: MouseEvent | TouchEvent) => {
        if (!resizingRef.current) return;
        const y = "touches" in ev ? ev.touches[0]!.clientY : (ev as MouseEvent).clientY;
        const delta = resizeStartY.current - y;
        const newH = Math.max(100, Math.min(600, resizeStartH.current + delta));
        setBottomPanelHeight(newH);
      };
      const onUp = () => {
        resizingRef.current = false;
        setBottomPanelHeight((h) => {
          safeStorage.setItem("bottomPanelHeight", String(h));
          return h;
        });
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("touchmove", onMove);
        window.removeEventListener("touchend", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("touchmove", onMove, { passive: false });
      window.addEventListener("touchend", onUp);
    },
    [bottomPanelHeight],
  );

  // Loading a chart template swaps the whole indicator list; the toolbar's
  // own menu toggles one at a time.
  const setIndicators = useCallback(
    (next: IndicatorType[]) => {
      for (const type of next) if (!activeIndicators.includes(type)) toggleIndicator(type);
      for (const type of activeIndicators) if (!next.includes(type)) toggleIndicator(type);
    },
    [activeIndicators, toggleIndicator],
  );
  const ticks = useTradingStore((s) => s.ticks);

  return (

    <div className="flex flex-col h-full overflow-hidden">
      <MarketClosedBanner symbolInfo={symbolInfo} />

      {/* ── Main Layout ──────────────────────────────────── */}
      <div className="axin-canvas flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* Chart + Bottom Panel */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Chart Area */}
          <div className="axin-chartcard flex flex-col flex-1 min-h-[200px] relative">
            <div className="axin-toolbar hidden shrink-0 md:block">      <ChartToolbar
        selectedSymbol={selectedSymbol}
        symbols={symbols}
        onSymbolChange={setSelectedSymbol}
        timeframe={timeframe}
        onTimeframeChange={handleTimeframeChange}
        activeIndicators={activeIndicators}
        onToggleIndicator={toggleIndicator}
        showIndicatorMenu={showIndicatorMenu}
        onToggleIndicatorMenu={() => setShowIndicatorMenu((v) => !v)}
        drawingTool={drawingTool}
        onDrawingTool={setDrawingTool}
        drawings={drawings}
        onClearDrawings={clearDrawings}
        rightPanel={rightPanel}
        onRightPanel={setRightPanel}
        showRightPanel={showRightPanel}
        onToggleRightPanel={() => setShowRightPanel((v) => !v)}
        tick={tick}
        symbolInfo={symbolInfo}
        isReplaying={isReplaying}
        replayAccountId={activeAccountId}
        activePlugins={activePlugins}
        onTogglePlugin={handleTogglePlugin}
        onSetIndicators={setIndicators}
        onSetPlugins={handleSetPlugins}
        magnetMode={chartPrefs.magnetMode}
        onCycleMagnet={cycleMagnetMode}
        stayInDrawingMode={chartPrefs.stayInDrawingMode}
        onToggleStayInDrawingMode={() =>
          updateChartPreferences({ stayInDrawingMode: !chartPrefs.stayInDrawingMode })
        }
        trailing={
          <>
            <button
              type="button"
              onClick={() => setChartLayout((n) => (n === 1 ? 2 : n === 2 ? 4 : 1))}
              aria-label="Grafik düzeni"
              title="Grafik düzeni: 1 / 2 / 4"
              className="flex items-center gap-1 rounded px-1.5 py-1 text-muted-foreground hover:bg-secondary"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              {chartLayout}
            </button>
            <ThemeToggle className="justify-center rounded px-1.5 py-1" />
            <span className={"mx-1 h-2 w-2 rounded-full " + (isFeedConnected ? "axin-pulse bg-buy" : "bg-sell")} title={isFeedConnected ? "Canlı" : "Bağlantı yok"} />
          </>
        }
      /></div>
            <div className="axin-chartwrap flex-1 min-h-0 relative">
            <ChartWorkspace
              layout={chartLayout}
              onLayoutChange={setChartLayout}
              symbols={symbols}
              selectedSymbol={selectedSymbol}
              timeframe={replayCandles ? "1m" : timeframe}
              candles={barReplay.candles ?? replayCandles ?? candles ?? []}
              tick={replayCandles || replaying ? undefined : tick}
              liveCandle={replayCandles || replaying ? undefined : liveCandle}
              pipDigits={pipDigits}
              symbolInfo={symbolInfo}
              baseProps={{
                isDark,
                activeIndicators,
                drawingTool,
                drawings,
                onAddDrawing: addDrawing,
                onUpdateDrawing: updateDrawing,
                onRemoveDrawing: removeDrawing,
                onDrawingComplete: () => setDrawingTool("none"),
                onDrawingToolSelect: setDrawingTool,
                onUndoDrawing: undoDrawing,
                onRedoDrawing: redoDrawing,
                magnetMode: chartPrefs.magnetMode,
                stayInDrawingMode: chartPrefs.stayInDrawingMode,
                positions: replaying ? replayPositions : chartPositions,
                orders: replaying ? [] : chartOrders,
                onModifyPosition: handleChartModifyPosition,
                replayTradeEvents,
                isReplaying: isReplaying || replaying,
                onPickBar: barReplay.mode === "pick" ? barReplay.pick : undefined,
                activePlugins,
                onTogglePlugin: handleTogglePlugin,
                accountEquity: account?.equity ?? account?.balance ?? 0,
                accountId: activeAccountId,
                onQuickOrder: replaying ? undefined : handleQuickOrder,
                onClearDrawings: clearDrawings,
                onClearIndicators: handleClearIndicators,
              }}
            />
            </div>
          </div>

          {/* Replay timeline scrubber — disabled until the feature is QA'd */}
          {REPLAY_ENABLED && isReplaying && activeAccountId != null && (
            <ReplayScrubber accountId={activeAccountId} />
          )}

          {/* ── Resize Handle ── */}
          <div
            onMouseDown={handleResizeStart}
            onTouchStart={handleResizeStart}
            className="hidden md:flex h-1.5 cursor-row-resize items-center justify-center hover:bg-primary/20 active:bg-primary/30 transition-colors group border-t border-border bg-secondary/40 touch-none"
          >
            <div className="w-8 h-0.5 rounded-full bg-border group-hover:bg-primary/50 transition-colors" />
          </div>

          {/* Desktop portfolio panel. Mobile opens the same panel from the workspace dock. */}
          <div className="axin-ledger hidden md:flex md:flex-col">
            <BottomPanel
              tab={bottomTab}
              onTabChange={handleBottomTabChange}
              positions={positions}
              orders={orders}
              candles={candles ?? []}
              symbol={selectedSymbol}
              timeframe={timeframe}
              accountId={activeAccountId}
              onModifyPosition={setModifyingPosition}
              onModifyOrder={setModifyingOrder}
              onSelectPositionSymbol={setSelectedSymbol}
              onSelectOrderSymbol={setSelectedSymbol}
              height={
                (bottomTab === "positions" && !positions.some((p) => p.quantity > 0)) ||
                (bottomTab === "orders" && !orders.some((o) => o.status === "PENDING" || o.status === "NEW"))
                  ? 100
                  : bottomPanelHeight
              }
              isFeedConnected={isFeedConnected}
              journalEntries={journalEntries}
              journalLoading={journalLoading}
              onCreateJournal={createJournal}
              onUpdateJournal={updateJournal}
              onDeleteJournal={deleteJournal}
              accountSummary={<AccountSummary compact />}
            />
          </div>
        </div>

        {/* Right Panel */}
        {showRightPanel && (
          <div className="axin-shelf hidden md:flex w-full md:w-[280px] xl:w-[320px] border-t md:border-t-0 md:border-l border-border flex-col bg-card overflow-hidden shrink-0 md:max-h-none">
            {rightPanel === "order" && (
              <>
              {/* Markets stay visible above the ticket when the screen is tall enough */}
              <div className="hidden h-[34%] min-h-52 shrink-0 flex-col overflow-hidden border-b border-border [@media(min-height:860px)]:flex">
                <WatchlistPanel
                  symbols={symbols}
                  ticks={ticks}
                  selectedSymbol={selectedSymbol}
                  onSelect={setSelectedSymbol}
                  oneClick={oneClick}
                  accountId={activeAccountId}
                  isFeedConnected={isFeedConnected}
                />
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <OrderPanel
                symbol={selectedSymbol}
                symbolInfo={symbolInfo}
                tick={tick}
                accountId={activeAccountId}
                oneClick={oneClick}
                onToggleOneClick={toggleOneClick}
                onConfirmOrder={setConfirmOrder}
                accountBalance={account?.balance}
                isFeedConnected={isFeedConnected}
                soundMuted={soundMuted}
                onToggleMute={toggleSoundMute}
                onOrderSuccess={onOrderSuccess}
              />
              </div>
              </>
            )}
            {rightPanel === "watchlist" && (
              <WatchlistPanel
                symbols={symbols}
                ticks={ticks}
                selectedSymbol={selectedSymbol}
                onSelect={setSelectedSymbol}
                oneClick={oneClick}
                accountId={activeAccountId}
                isFeedConnected={isFeedConnected}
              />
            )}
            {rightPanel === "news" && (
              <div className="flex-1 overflow-y-auto p-2 space-y-2">
                <MarketNewsFeed symbol={selectedSymbol} />
              </div>
            )}
            {rightPanel === "tv-analysis" && (
              <div className="flex-1 overflow-hidden">
                <TradingViewTechnicalAnalysis
                  symbol={selectedSymbol}
                  theme={isDark ? "dark" : "light"}
                  interval={timeframe}
                  width="100%"
                  height="100%"
                />
              </div>
            )}
          </div>
        )}
      </div>

      <MobileWorkspaceDock
        activeIndicators={activeIndicators}
        onToggleIndicator={toggleIndicator}
        watchlist={(closeMobileSheet) => (
          <WatchlistPanel
            symbols={symbols}
            ticks={ticks}
            selectedSymbol={selectedSymbol}
            onSelect={(symbol) => {
              setSelectedSymbol(symbol);
              closeMobileSheet();
            }}
            oneClick={oneClick}
            accountId={activeAccountId}
            isFeedConnected={isFeedConnected}
          />
        )}
        chartBar={(open) => (
          <ChartActionBar replay={barReplay} onTrade={open.trade} onAnalysis={open.analysis} />
        )}
        tools={[
          { label: "Çubuk Tekrarı", icon: Rewind, run: barReplay.start },
          { label: "Grafik ayarları", icon: Settings2, run: () => sendChartCommand("settings") },
          { label: "Ekran görüntüsü", icon: Camera, run: () => sendChartCommand("screenshot") },
          { label: "Nesne ağacı", icon: Layers, run: () => sendChartCommand("object-tree") },
          { label: "Çizimleri sil", icon: Eraser, run: clearDrawings },
        ]}
        trade={(closeMobileSheet) => (
          <OrderPanel
            symbol={selectedSymbol}
            symbolInfo={symbolInfo}
            tick={tick}
            accountId={activeAccountId}
            oneClick={oneClick}
            onToggleOneClick={toggleOneClick}
            onConfirmOrder={setConfirmOrder}
            accountBalance={account?.balance}
            isFeedConnected={isFeedConnected}
            soundMuted={soundMuted}
            onToggleMute={toggleSoundMute}
            onOrderSuccess={() => {
              onOrderSuccess();
              closeMobileSheet();
            }}
          />
        )}
        portfolio={
          <>
            <AccountSummary />
            <BottomPanel
              tab={portfolioTab}
              onTabChange={(tab) => setPortfolioTab(tab as typeof portfolioTab)}
              only={["positions", "orders", "history"]}
              positions={positions}
              orders={orders}
              candles={candles ?? []}
              symbol={selectedSymbol}
              timeframe={timeframe}
              accountId={activeAccountId}
              onModifyPosition={setModifyingPosition}
              onModifyOrder={setModifyingOrder}
              onSelectPositionSymbol={setSelectedSymbol}
              onSelectOrderSymbol={setSelectedSymbol}
              isFeedConnected={isFeedConnected}
              journalEntries={journalEntries}
              journalLoading={journalLoading}
              onCreateJournal={createJournal}
              onUpdateJournal={updateJournal}
              onDeleteJournal={deleteJournal}
              mobileExpanded
            />
          </>
        }
        extras={(isHyperliquidMode() ? (["journal", "script"] as const) : (["journal", "calendar", "script"] as const)).map((id) => ({
          id,
          content: (
            <BottomPanel
              tab={id}
              onTabChange={() => undefined}
              only={[id]}
              positions={positions}
              orders={orders}
              candles={candles ?? []}
              symbol={selectedSymbol}
              timeframe={timeframe}
              accountId={activeAccountId}
              onModifyPosition={setModifyingPosition}
              onModifyOrder={setModifyingOrder}
              onSelectPositionSymbol={setSelectedSymbol}
              onSelectOrderSymbol={setSelectedSymbol}
              isFeedConnected={isFeedConnected}
              journalEntries={journalEntries}
              journalLoading={journalLoading}
              onCreateJournal={createJournal}
              onUpdateJournal={updateJournal}
              onDeleteJournal={deleteJournal}
              mobileExpanded
            />
          ),
        }))}
        settings={<ThemeToggle label="Tema değiştir" className="h-11 w-full px-3 text-left" />}
        news={isHyperliquidMode() ? null : <MarketNewsFeed symbol={selectedSymbol} />}
      />

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}

