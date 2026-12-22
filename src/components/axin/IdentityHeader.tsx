import { Search } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle.tsx";
import { useTerminal } from "../../terminal/use-terminal.ts";
import { TIMEFRAMES } from "../../pages/trading/constants.ts";
import { formatNumber, cn } from "../../lib/utils.ts";

/** AXIN IdentityHeader: big symbol + live price + timeframe capsule. */
export function IdentityHeader({ onOpenPalette }: { onOpenPalette: () => void }) {
  const { selectedSymbol, symbolInfo, tick, timeframe, setTimeframe, pipDigits, isFeedConnected } = useTerminal();
  const mid = tick ? (tick.bid + tick.ask) / 2 : undefined;
  return (
    <div className="axin-identity shrink-0 px-3 py-2 md:px-4">
      <div className="flex items-end justify-between gap-3 md:gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-lg font-semibold leading-none tracking-tight md:text-xl">{selectedSymbol}</h1>
            <button type="button" onClick={onOpenPalette} aria-label="Ara veya komut ver"
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground">
              <Search className="h-4 w-4" />
            </button>
            <span className={cn("h-2 w-2 rounded-full", isFeedConnected ? "axin-pulse bg-buy" : "bg-sell")} title={isFeedConnected ? "Canlı" : "Bağlantı yok"} />
          </div>
          <div className="axin-sub mt-0.5 truncate text-[11px] text-muted-foreground">{symbolInfo?.displayName ?? "Piyasa"}</div>
        </div>
        <div className="ml-auto text-right">
          <div className="font-mono text-xl font-medium leading-none tabular-nums md:text-2xl">{mid != null ? formatNumber(mid, pipDigits) : "—"}</div>
          <div className="axin-sub mt-1 text-[11px] text-muted-foreground">{tick ? `Bid ${formatNumber(tick.bid, pipDigits)} · Ask ${formatNumber(tick.ask, pipDigits)}` : "Veri bekleniyor"}</div>
        </div>
        <ThemeToggle className="hidden h-8 w-8 shrink-0 justify-center self-center rounded-full border border-border md:flex" />
      </div>
      {/* Mobile: one full-width row of timeframes, 44px-ish targets */}
      <div role="group" aria-label="Zaman dilimi" className="no-scrollbar mt-2 flex overflow-x-auto rounded-xl bg-secondary p-0.5 md:hidden">
        {TIMEFRAMES.map((tf) => (
          <button key={tf} type="button" onClick={() => setTimeframe(tf)} aria-pressed={tf === timeframe}
            className={cn("min-h-10 min-w-9 flex-1 rounded-[10px] px-1 text-xs font-medium transition-colors", tf === timeframe ? "bg-card text-copper shadow-sm" : "text-muted-foreground")}>{tf}</button>
        ))}
      </div>
    </div>
  );
}
