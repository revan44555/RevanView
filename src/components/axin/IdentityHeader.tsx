import { useTerminal } from "../../terminal/use-terminal.ts";
import { TIMEFRAMES } from "../../pages/trading/constants.ts";
import { formatNumber, cn } from "../../lib/utils.ts";

/** AXIN IdentityHeader: big symbol + live price + timeframe capsule. */
export function IdentityHeader() {
  const { selectedSymbol, symbolInfo, tick, timeframe, setTimeframe, pipDigits } = useTerminal();
  const mid = tick ? (tick.bid + tick.ask) / 2 : undefined;
  return (
    <div className="flex shrink-0 items-end justify-between gap-4 px-4 pb-2 pt-3">
      <div>
        <h1 className="text-xl font-semibold leading-none tracking-tight">{selectedSymbol}</h1>
        <div className="mt-0.5 text-[11px] text-muted-foreground">{symbolInfo?.description ?? "Piyasa"}</div>
        <div className="mt-2 inline-flex rounded-full bg-secondary p-0.5">
          {TIMEFRAMES.map((tf) => (
            <button key={tf} onClick={() => setTimeframe(tf)}
              className={cn("rounded-full px-2.5 py-0.5 text-[11px] transition-colors", tf === timeframe ? "bg-card text-copper shadow-sm" : "text-muted-foreground hover:text-foreground")}>{tf}</button>
          ))}
        </div>
      </div>
      <div className="text-right">
        <div className="font-mono text-2xl font-medium leading-none tabular-nums">{mid != null ? formatNumber(mid, pipDigits) : "—"}</div>
        <div className="mt-1 text-[11px] text-muted-foreground">{tick ? `Bid ${formatNumber(tick.bid, pipDigits)} · Ask ${formatNumber(tick.ask, pipDigits)}` : "Veri bekleniyor"}</div>
      </div>
    </div>
  );
}
