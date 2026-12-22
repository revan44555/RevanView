import { ArrowUpDown, ChevronDown, Ellipsis, Pause, PencilLine, Play, SkipForward, Undo2, X } from "lucide-react";
import { useTerminal } from "../../terminal/use-terminal.ts";
import { TIMEFRAMES, type Timeframe } from "../../pages/trading/constants.ts";
import { BAR_SPEEDS, type BarReplay } from "../../pages/trading/use-bar-replay.ts";
import { sendChartCommand } from "../../lib/chart-events.ts";
import { cn } from "../../lib/utils.ts";

const button = "flex h-12 min-w-11 items-center justify-center gap-1 rounded-lg px-2 active:bg-secondary disabled:opacity-35";

/**
 * Phone toolbar under the chart: symbol, interval, draw, trade, analysis, undo.
 * While bar replay runs it turns into the replay controls.
 */
export function ChartActionBar({ replay, onSymbol, onTrade, onAnalysis }: {
  replay: BarReplay;
  onSymbol: () => void;
  onTrade: () => void;
  onAnalysis: () => void;
}) {
  const { selectedSymbol, timeframe, setTimeframe, undoDrawing, drawings, isFeedConnected } = useTerminal();

  if (replay.mode === "pick") {
    return (
      <div className="flex h-12 items-center justify-between pl-3 pr-1">
        <span className="text-sm font-medium text-primary">Başlangıç için grafikte bir çubuğa dokunun</span>
        <button type="button" aria-label="Tekrardan çık" onClick={replay.stop} className={button}><X className="h-5 w-5" /></button>
      </div>
    );
  }
  if (replay.mode === "on") {
    return (
      <div className="flex h-12 items-center justify-around px-1">
        <button type="button" aria-label="Başlangıcı yeniden seç" onClick={replay.start} className={cn(button, "text-xs font-medium")}>Başlangıç</button>
        <button type="button" aria-label={replay.playing ? "Duraklat" : "Oynat"} onClick={replay.toggle} disabled={replay.atEnd} className={button}>
          {replay.playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
        </button>
        <button type="button" aria-label="Bir çubuk ileri" onClick={replay.step} disabled={replay.atEnd} className={button}><SkipForward className="h-5 w-5" /></button>
        <select aria-label="Tekrar hızı" value={replay.speed} onChange={(e) => replay.setSpeed(Number(e.target.value))} className="h-10 rounded-lg bg-secondary px-2 text-sm">
          {BAR_SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
        </select>
        <button type="button" aria-label="Tekrardan çık" onClick={replay.stop} className={button}><X className="h-5 w-5" /></button>
      </div>
    );
  }
  return (
    <div className="flex h-12 items-center px-1">
      <button type="button" onClick={onSymbol} aria-label="Ara veya komut ver" className={cn(button, "text-[15px] font-bold")}>
        <span className={cn("h-1.5 w-1.5 rounded-full", isFeedConnected ? "bg-buy" : "bg-sell")} title={isFeedConnected ? "Canlı" : "Bağlantı yok"} />
        {selectedSymbol}
        <ChevronDown className="h-3 w-3 opacity-60" />
      </button>
      <select aria-label="Zaman dilimi" value={timeframe} onChange={(e) => setTimeframe(e.target.value as Timeframe)} className="h-12 rounded-lg bg-transparent px-1 text-[15px] font-semibold text-copper">
        {TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
      </select>
      <span className="flex-1" />
      <button type="button" aria-label="Çizim araçları" onClick={() => sendChartCommand("draw-toggle")} className={button}><PencilLine className="h-5 w-5" /></button>
      <button type="button" aria-label="İşlem" onClick={onTrade} className={button}>
        <span className="flex h-7 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground"><ArrowUpDown className="h-4 w-4" strokeWidth={2.25} /></span>
      </button>
      <button type="button" aria-label="Analiz merkezi" onClick={onAnalysis} className={button}><Ellipsis className="h-5 w-5" /></button>
      <span className="mx-0.5 h-6 w-px bg-border" />
      <button type="button" aria-label="Geri al" onClick={undoDrawing} disabled={drawings.length === 0} className={button}><Undo2 className="h-5 w-5" /></button>
    </div>
  );
}
