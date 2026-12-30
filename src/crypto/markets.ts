/** Which Binance market a symbol belongs to. The name alone says it. */
export type Market = "usdm" | "spot" | "coinm";

/** Spot pairs share their names with futures, so they carry a suffix. */
export const SPOT_SUFFIX = ".S";

export function marketOf(symbol: string): Market {
  if (symbol.endsWith(SPOT_SUFFIX)) return "spot";
  return symbol.endsWith("USD_PERP") ? "coinm" : "usdm";
}

export const MARKET_LABELS: Record<Market, string> = { usdm: "USDT-M", spot: "Spot", coinm: "COIN-M" };
