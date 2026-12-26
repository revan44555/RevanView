import { useState } from "react";
import { ArrowLeftToLine, ChevronDown, Ellipsis, GripVertical, Pause, PencilLine, Play, Redo2, Undo2, X } from "lucide-react";
import { useTerminal } from "../../terminal/use-terminal.ts";
import { TimeframePicker } from "../../pages/trading/TimeframePicker.tsx";
import { useWatchlists } from "../../pages/trading/watchlists.ts";
import { BAR_SPEEDS, REPLAY_QUANTITIES, type BarReplay } from "../../pages/trading/use-bar-replay.ts";
import { useDragOffset } from "../../hooks/useDragOffset.ts";
import { getAdapter, hasAdapter } from "../../adapter/index.ts";
import { sendChartCommand } from "../../lib/chart-events.ts";
import { ReplayIcon } from "./ReplayIcon.tsx";
import { SymbolIcon } from "./SymbolIcon.tsx";
import { Sheet } from "./Sheet.tsx";
import { Wheel } from "./Wheel.tsx";
import { cn, formatCurrency } from "../../lib/utils.ts";

const tool = "flex h-12 w-11 shrink-0 items-center justify-center rounded-lg active:bg-secondary disabled:opacity-35";
const button = "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg active:bg-secondary disabled:opacity-35";
const WHEEL_TIMEFRAMES = ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w", "1M"];

/** The practice account while replaying: a small pill that can be dragged aside. */
function PracticePill({ replay }: { replay: BarReplay }) {
  const drag = useDragOffset();
  const { position, pnl } = replay;
  return (
    <div
      style={drag.style}
      onPointerDown={drag.onPointerDown}
      className="fixed left-2 top-[calc(env(safe-area-inset-top,0px)+0.375rem)] z-20 flex touch-none items-center gap-1 rounded-full border border-border bg-card/95 py-1 pl-1 pr-1 text-xs shadow-lg"
    >
      <GripVertical aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
      <button type="button" onClick={replay.sell} className="h-8 min-w-11 rounded-full bg-sell px-2 font-bold text-white active:opacity-80">Sat</button>
      <select aria-label="Tekrar miktarı" value={replay.quantity} onChange={(e) => replay.setQuantity(Number(e.target.value))} className="h-8 rounded-full bg-secondary px-1 text-xs">
        {REPLAY_QUANTITIES.map((q) => <option key={q} value={q}>{q}</option>)}
      </select>
      <button type="button" onClick={replay.buy} className="h-8 min-w-11 rounded-full bg-buy px-2 font-bold text-white active:opacity-80">Al</button>
      {(position || pnl !== 0) && (
        <span className={cn("px-1 font-mono", pnl >= 0 ? "text-buy" : "text-sell")}>
          {position && <span className="text-foreground">{position.quantity > 0 ? "+" : ""}{position.quantity} </span>}
          {pnl >= 0 ? "+" : ""}{formatCurrency(pnl)}
        </span>
      )}
      {position && <button type="button" onClick={replay.closePosition} className="h-8 rounded-full bg-secondary px-2.5 font-medium">Kapat</button>}
    </div>
  );
}

/** One row of replay controls, sitting on top of the usual toolbar. */
function ReplayBar({ replay }: { replay: BarReplay }) {
  const [leaving, setLeaving] = useState(false);
  const picking = replay.mode === "pick";
  return (
    <div lang="tr" role="toolbar" aria-label="Çubuk tekrarı" data-replay-bar="" className="relative flex h-11 items-center justify-between border-b border-border px-2">
      {!picking && <PracticePill replay={replay} />}
      <button type="button" aria-label="Başlangıç mumunu seç" aria-pressed={picking} onClick={replay.start} className={cn(button, picking && "text-primary")}><ArrowLeftToLine className="h-5 w-5" /></button>
      <button type="button" aria-label={replay.playing ? "Duraklat" : "Oynat"} onClick={picking ? replay.confirm : replay.toggle} disabled={!picking && replay.atEnd} className={cn(button, picking && "text-primary")}>
        {replay.playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
      </button>
      <label className="flex h-9 items-center gap-1 rounded-lg bg-secondary px-3 text-sm font-semibold">
        <select aria-label="Tekrar hızı" value={replay.speed} onChange={(e) => replay.setSpeed(Number(e.target.value))} className="appearance-none border-0 bg-transparent text-center outline-none">
          {BAR_SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
        </select>
        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
      </label>
      <button type="button" aria-label="Tekrardan çık" onClick={picking ? replay.stop : () => setLeaving(true)} className={button}><X className="h-5 w-5" /></button>
      {leaving && (
        <Sheet onClose={() => setLeaving(false)}>
          <div role="alertdialog" aria-label="Tekrardan çık" lang="tr" onClick={(e) => e.stopPropagation()} className="w-full rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-foreground md:w-80 md:rounded-2xl">
            <p className="text-sm">Çubuk Tekrarı’ndan çıkılsın mı?</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setLeaving(false)} className="h-10 rounded-lg px-4 text-sm font-semibold">Hayır</button>
              <button type="button" onClick={() => { setLeaving(false); replay.stop(); }} className="h-10 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground">Evet</button>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/**
 * Phone toolbar under the chart: symbol, interval, draw, replay, analysis, undo.
 * Bar replay adds its row above; this one stays as it is.
 */
export function ChartActionBar({ replay, onAnalysis }: {
  replay: BarReplay;
  onAnalysis: () => void;
}) {
  const { symbols, selectedSymbol, setSelectedSymbol, timeframe, setTimeframe, undoDrawing, redoDrawing, canUndoDrawing, canRedoDrawing, isFeedConnected } = useTerminal();
  const lists = useWatchlists((w) => w.lists);
  const active = useWatchlists((w) => w.active);
  const hidden = useWatchlists((w) => w.hidden);
  const pinned = useWatchlists((w) => w.pinned);
  // The wheel runs through the pairs of the open watchlist, pinned ones first.
  const list = lists.find((l) => l.id === active);
  const rank = (name: string) => pinned.indexOf(name) + 1 || pinned.length + 1;
  const names = symbols
    .map((s) => s.name)
    .filter((n) => n === selectedSymbol || (list ? list.symbols.includes(n) : !hidden.includes(n)))
    .sort((a, b) => rank(a) - rank(b));
  const supported = hasAdapter() ? getAdapter().marketData.timeframes : undefined;
  const timeframes = WHEEL_TIMEFRAMES.filter((tf) => !supported || supported.includes(tf));

  return (
    <div>
      {replay.mode !== "off" && <ReplayBar replay={replay} />}
      {/* As on TradingView: one full-width row of spaced controls, with undo and
          redo just past the right edge, a swipe away. */}
      <div className="no-scrollbar flex h-12 snap-x snap-mandatory overflow-x-auto overscroll-x-contain">
        {/* Pair and interval on the left, the tools together on the right. */}
        <div className="flex w-full shrink-0 snap-start items-center pl-2 pr-1">
          <Wheel className="min-w-0" items={names} value={selectedSymbol} onPick={setSelectedSymbol} render={(name) => <><SymbolIcon symbol={name} /> {name}</>}>
            <span className="flex h-12 items-center gap-1.5 text-sm font-bold">
              <span title={isFeedConnected ? "Canlı" : "Bağlantı yok"} className={cn("flex", !isFeedConnected && "opacity-40 grayscale")}><SymbolIcon symbol={selectedSymbol} className="h-4 w-4" /></span>
              <span className="truncate">{selectedSymbol}</span>
            </span>
          </Wheel>
          <Wheel items={timeframes} value={timeframe} onPick={setTimeframe} render={(tf) => tf}>
            <TimeframePicker value={timeframe} onChange={setTimeframe} className="ml-1.5 h-12 min-w-9 shrink-0 rounded-lg px-1 text-sm font-semibold active:bg-secondary" />
          </Wheel>
          <button type="button" aria-label="Çizim araçları" onClick={() => sendChartCommand("draw-toggle")} className={cn(tool, "ml-auto")}><PencilLine className="h-5 w-5" /></button>
          <button type="button" aria-label="Çubuk Tekrarı" aria-pressed={replay.mode !== "off"} onClick={replay.mode === "off" ? replay.start : undefined} className={cn(tool, replay.mode !== "off" && "text-primary")}><ReplayIcon className="h-6 w-6" /></button>
          <button type="button" aria-label="Analiz merkezi" onClick={onAnalysis} className={tool}><Ellipsis className="h-5 w-5" /></button>
        </div>
        <div className="flex shrink-0 snap-end items-center gap-3 border-l border-border px-3">
          <button type="button" aria-label="Geri al" onClick={undoDrawing} disabled={!canUndoDrawing} className={tool}><Undo2 className="h-5 w-5" /></button>
          <button type="button" aria-label="İleri al" onClick={redoDrawing} disabled={!canRedoDrawing} className={tool}><Redo2 className="h-5 w-5" /></button>
        </div>
      </div>
    </div>
  );
}
