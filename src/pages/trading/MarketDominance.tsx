import { useQuery } from "@tanstack/react-query";

/**
 * Market-cap dominance of BTC and USDT, from CoinGecko's keyless global
 * endpoint. It only gives the current figure, so there is no chart for it.
 */
export function MarketDominance() {
  const { data } = useQuery({
    queryKey: ["market-dominance"],
    queryFn: async () => {
      const response = await fetch("https://api.coingecko.com/api/v3/global");
      if (!response.ok) throw new Error(`CoinGecko: ${response.status}`);
      const body = (await response.json()) as { data?: { market_cap_percentage?: { btc?: number; usdt?: number } } };
      const share = body.data?.market_cap_percentage;
      if (share?.btc == null || share.usdt == null) throw new Error("CoinGecko: no dominance");
      return { btc: share.btc, usdt: share.usdt };
    },
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    retry: false,
  });
  if (!data) return null;
  return (
    <div lang="tr" className="flex gap-4 border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
      <span>BTC Dominans <b className="font-mono text-foreground">%{data.btc.toFixed(2)}</b></span>
      <span>USDT Dominans <b className="font-mono text-foreground">%{data.usdt.toFixed(2)}</b></span>
    </div>
  );
}
