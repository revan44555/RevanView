import { useTerminal } from "../../terminal/use-terminal.ts";
import { TIMEFRAMES } from "../../pages/trading/constants.ts";
import { formatNumber, cn } from "../../lib/utils.ts";

/** AXIN IdentityHeader: big symbol + live price + timeframe capsule. */
export function IdentityHeader() {
  const { selectedSymbol, symbolInfo, tick, timeframe, setTimeframe, pipDigits } = useTerminal();
  const mid = tick ? (tick.bid + tick.ask) / 2 : undefined;
  return (
    <div className="shrink-0 px-3 pb-2 pt-2 md:px-4 md:pt-3">
      <div className="flex items-end justify-between gap-3 md:gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-none tracking-tight md:text-xl">{selectedSymbol}</h1>
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{symbolInfo?.displayName ?? "Piyasa"}</div>
          <div className="mt-2 hidden rounded-full bg-secondary p-0.5 md:inline-flex">
            {TIMEFRAMES.map((tf) => (
              <button key={tf} onClick={() => setTimeframe(tf)}
                className={cn("rounded-full px-2.5 py-0.5 text-[11px] transition-colors", tf === timeframe ? "bg-card text-copper shadow-sm" : "text-muted-foreground hover:text-foreground")}>{tf}</button>
            ))}
          </div>
        </div>
        <div className="text-right">
          <div className="font-mono text-xl font-medium leading-none tabular-nums md:text-2xl">{mid != null ? formatNumber(mid, pipDigits) : "—"}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">{tick ? `Bid ${formatNumber(tick.bid, pipDigits)} · Ask ${formatNumber(tick.ask, pipDigits)}` : "Veri bekleniyor"}</div>
        </div>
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
