import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { getAdapter, hasAdapter } from "../../adapter/registry.ts";
import { MARKET_LABELS, type Market } from "../../crypto/markets.ts";
import { cn, formatNumber } from "../../lib/utils.ts";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const two = (n: number) => String(n).padStart(2, "0");

function Countdown({ to }: { to: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.floor((to - now) / 1000));
  return <>{`${two(Math.floor(left / 3600))}:${two(Math.floor((left % 3600) / 60))}:${two(left % 60)}`}</>;
}

/** The selected symbol's market: 24h range and volume, and for futures funding and open interest. */
export function MarketInfo({ symbol }: { symbol: string }) {
  const feed = hasAdapter() ? getAdapter().marketData : undefined;
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ["symbol-info", symbol],
    queryFn: () => feed!.getSymbolInfo!(symbol),
    enabled: Boolean(feed?.getSymbolInfo && symbol),
    refetchInterval: 10_000,
    retry: 1,
  });
  if (!data || (data.high === undefined && data.mark === undefined)) return null;
  const price = (n: number) => formatNumber(n, n >= 100 ? 2 : n >= 1 ? 4 : 6);
  const cells: Array<[string, React.ReactNode, string?]> = [];
  if (data.high !== undefined) cells.push(["24s yüksek", price(data.high)], ["24s düşük", price(data.low!)], ["24s hacim", `$${compact.format(data.quoteVolume ?? 0)}`]);
  if (data.fundingRate !== undefined) {
    cells.push(["Fonlama", `${(data.fundingRate * 100).toFixed(4)}%`, data.fundingRate >= 0 ? "text-buy" : "text-sell"]);
    if (data.nextFundingAt) cells.push(["Kalan", <Countdown key="left" to={data.nextFundingAt} />]);
  }
  if (data.openInterestUsd !== undefined) cells.push(["Açık poz.", `$${compact.format(data.openInterestUsd)}`]);

  const funding = data.fundingRate;

  // One line until opened, so the list below keeps its room.
  return (
    <section lang="tr" aria-label="Piyasa bilgisi" className="shrink-0 border-b border-border text-[11px]">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left">
        <span className="min-w-0 flex-1 truncate font-semibold">
          {open ? `${symbol.replace(/\.S$/, "")} · ${MARKET_LABELS[data.market as Market]}` : MARKET_LABELS[data.market as Market]}
        </span>
        {!open && funding !== undefined && (
          <span className="font-mono text-muted-foreground">
            Fonlama <span className={funding >= 0 ? "text-buy" : "text-sell"}>{(funding * 100).toFixed(4)}%</span>
            {data.nextFundingAt ? <> · <Countdown to={data.nextFundingAt} /></> : null}
          </span>
        )}
        <ChevronDown aria-hidden className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground", open && "rotate-180")} />
      </button>
      {open && (
        <dl className="grid grid-cols-3 gap-x-2 gap-y-1 px-3 pb-2">
          {cells.map(([name, value, tone]) => (
            <div key={name}>
              <dt className="text-[9px] uppercase tracking-wider text-muted-foreground">{name}</dt>
              <dd className={cn("font-mono", tone)}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
