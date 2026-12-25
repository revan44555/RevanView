import { ArrowUpDown, Ellipsis, Pause, PencilLine, Play, Redo2, RotateCcw, SkipForward, Undo2, X } from "lucide-react";
import { useTerminal } from "../../terminal/use-terminal.ts";
import { TIMEFRAMES, type Timeframe } from "../../pages/trading/constants.ts";
import { BAR_SPEEDS, REPLAY_QUANTITIES, type BarReplay } from "../../pages/trading/use-bar-replay.ts";
import { sendChartCommand } from "../../lib/chart-events.ts";
import { SymbolIcon } from "./SymbolIcon.tsx";
import { cn, formatCurrency } from "../../lib/utils.ts";

const tool = "flex h-12 w-11 shrink-0 items-center justify-center rounded-lg active:bg-secondary disabled:opacity-35";
const button = "flex h-12 min-w-11 items-center justify-center gap-1 rounded-lg px-2 active:bg-secondary disabled:opacity-35";

/**
 * Phone toolbar under the chart: symbol, interval, draw, trade, analysis, undo.
 * While bar replay runs it turns into the replay controls.
 */
export function ChartActionBar({ replay, onTrade, onAnalysis }: {
  replay: BarReplay;
  onTrade: () => void;
  onAnalysis: () => void;
}) {
  const { selectedSymbol, timeframe, setTimeframe, undoDrawing, redoDrawing, canUndoDrawing, canRedoDrawing, isFeedConnected } = useTerminal();

  if (replay.mode === "pick") {
    return (
      <div className="flex h-12 items-center justify-between pl-3 pr-1">
        <span className="text-sm font-medium text-primary">Başlangıç için grafikte bir çubuğa dokunun</span>
        <button type="button" aria-label="Tekrardan çık" onClick={replay.stop} className={button}><X className="h-5 w-5" /></button>
      </div>
    );
  }
  if (replay.mode === "on") {
    const { position } = replay;
    return (
      <div className="relative flex h-12 items-center justify-between px-1">
        {/* Practice account strip, floating just above the toolbar. */}
        <div className="absolute bottom-full left-2 mb-8 flex items-center gap-2 rounded-xl border border-border bg-card/95 py-1 pl-2 pr-1 text-xs shadow-lg">
          <select aria-label="Tekrar miktarı" value={replay.quantity} onChange={(e) => replay.setQuantity(Number(e.target.value))} className="h-9 rounded-lg bg-secondary px-1 text-sm">
            {REPLAY_QUANTITIES.map((q) => <option key={q} value={q}>{q}</option>)}
          </select>
          <span className="font-mono">
            {position ? `${position.quantity > 0 ? "AL" : "SAT"} ${Math.abs(position.quantity)}` : "Pozisyon yok"}
            <span className="block">
              K/Z <span className={replay.pnl >= 0 ? "text-buy" : "text-sell"}>{replay.pnl >= 0 ? "+" : ""}{formatCurrency(replay.pnl)}</span>
            </span>
          </span>
          {position && <button type="button" onClick={replay.closePosition} className="h-9 rounded-lg bg-secondary px-3 font-medium">Kapat</button>}
        </div>
        <button type="button" aria-label="Başlangıcı yeniden seç" onClick={replay.start} className={button}><RotateCcw className="h-5 w-5" /></button>
        <button type="button" aria-label={replay.playing ? "Duraklat" : "Oynat"} onClick={replay.toggle} disabled={replay.atEnd} className={button}>
          {replay.playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
        </button>
        <button type="button" aria-label="Bir çubuk ileri" onClick={replay.step} disabled={replay.atEnd} className={button}><SkipForward className="h-5 w-5" /></button>
        <select aria-label="Tekrar hızı" value={replay.speed} onChange={(e) => replay.setSpeed(Number(e.target.value))} className="h-10 rounded-lg bg-secondary px-1 text-sm">
          {BAR_SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
        </select>
        <button type="button" onClick={replay.sell} className="h-10 min-w-12 rounded-lg bg-sell px-2 text-sm font-bold text-white active:opacity-80">SAT</button>
        <button type="button" onClick={replay.buy} className="h-10 min-w-12 rounded-lg bg-buy px-2 text-sm font-bold text-white active:opacity-80">AL</button>
        <button type="button" aria-label="Tekrardan çık" onClick={replay.stop} className={button}><X className="h-5 w-5" /></button>
      </div>
    );
  }
  return (
    // As on TradingView: one full-width row of spaced controls, with undo and
    // redo just past the right edge, a swipe away.
    <div className="no-scrollbar flex h-12 snap-x snap-mandatory overflow-x-auto overscroll-x-contain">
      <div className="flex w-full shrink-0 snap-start items-center justify-between pl-3 pr-2">
        <span className="flex shrink-0 items-center gap-1.5 text-sm font-bold">
          <span title={isFeedConnected ? "Canlı" : "Bağlantı yok"} className={cn("flex", !isFeedConnected && "opacity-40 grayscale")}><SymbolIcon symbol={selectedSymbol} /></span>
          <span className="max-w-[8rem] truncate">{selectedSymbol}</span>
        </span>
        <select aria-label="Zaman dilimi" value={timeframe} onChange={(e) => setTimeframe(e.target.value as Timeframe)} className="h-12 w-11 shrink-0 appearance-none rounded-lg !border-0 bg-transparent !px-0 !ring-0 text-center text-sm font-semibold text-foreground">
          {TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
        </select>
        <button type="button" aria-label="Çizim araçları" onClick={() => sendChartCommand("draw-toggle")} className={tool}><PencilLine className="h-5 w-5" /></button>
        <button type="button" aria-label="İşlem" onClick={onTrade} className={tool}>
          <span className="flex h-7 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground"><ArrowUpDown className="h-4 w-4" strokeWidth={2.25} /></span>
        </button>
        <button type="button" aria-label="Analiz merkezi" onClick={onAnalysis} className={tool}><Ellipsis className="h-5 w-5" /></button>
      </div>
      <div className="flex shrink-0 snap-end items-center gap-3 border-l border-border px-3">
        <button type="button" aria-label="Geri al" onClick={undoDrawing} disabled={!canUndoDrawing} className={tool}><Undo2 className="h-5 w-5" /></button>
        <button type="button" aria-label="İleri al" onClick={redoDrawing} disabled={!canRedoDrawing} className={tool}><Redo2 className="h-5 w-5" /></button>
      </div>
    </div>
  );
}
