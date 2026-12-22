import { useCandles } from "../../services/queries.ts";
import { cn } from "../../lib/utils.ts";

/** Today's change and a 30-day sparkline for one row of the market list. */
export function WatchTrend({ symbol, price }: { symbol: string; price?: number }) {
  const { data } = useCandles(symbol, "1d", 30);
  const today = data?.at(-1);
  if (!data || !today || !(today.open > 0)) return <span className="w-14 shrink-0" />;
  const closes = [...data.slice(0, -1).map((c) => c.close), price ?? today.close];
  const change = (((price ?? today.close) - today.open) / today.open) * 100;
  const min = Math.min(...closes);
  const range = Math.max(...closes) - min || 1;
  const points = closes
    .map((v, i) => `${(i / Math.max(1, closes.length - 1)) * 56},${16 - ((v - min) / range) * 14 - 1}`)
    .join(" ");
  return (
    <span className={cn("flex w-14 shrink-0 flex-col items-end", change >= 0 ? "text-buy" : "text-sell")}>
      <svg width="56" height="16" viewBox="0 0 56 16" aria-hidden="true">
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.25" />
      </svg>
      <span className="font-mono text-[10px]">{`${change >= 0 ? "+" : ""}${change.toFixed(2)}%`}</span>
    </span>
  );
}
