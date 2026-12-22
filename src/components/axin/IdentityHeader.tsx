import { Activity, ChevronDown } from "lucide-react";
import { useTerminal } from "../../terminal/use-terminal.ts";
import { TIMEFRAMES, type Timeframe } from "../../pages/trading/constants.ts";
import { cn } from "../../lib/utils.ts";

/**
 * Phone chart bar: symbol, interval, indicators. The price is already on the
 * chart, so it is not repeated here; wider screens use `ChartToolbar`.
 */
export function IdentityHeader({ onOpenPalette }: { onOpenPalette: () => void }) {
  const { selectedSymbol, timeframe, setTimeframe, isFeedConnected, isReplaying } = useTerminal();
  const button = "flex h-10 items-center gap-1 rounded-lg px-2.5 hover:bg-secondary active:bg-secondary";
  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-border px-1 md:hidden">
      <button type="button" onClick={onOpenPalette} aria-label="Ara veya komut ver" className={cn(button, "text-sm font-bold")}>
        {selectedSymbol}
        <ChevronDown className="h-3 w-3 opacity-60" />
      </button>
      <select
        aria-label="Zaman dilimi"
        value={timeframe}
        disabled={isReplaying}
        onChange={(e) => setTimeframe(e.target.value as Timeframe)}
        className="h-10 rounded-lg bg-transparent px-2 text-sm font-semibold text-copper"
      >
        {TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
      </select>
      <button type="button" onClick={onOpenPalette} aria-label="Göstergeler" className={cn(button, "text-muted-foreground")}>
        <Activity className="h-4 w-4" />
      </button>
      <span className={cn("ml-auto mr-2 h-2 w-2 rounded-full", isFeedConnected ? "axin-pulse bg-buy" : "bg-sell")} title={isFeedConnected ? "Canlı" : "Bağlantı yok"} />
    </div>
  );
}
