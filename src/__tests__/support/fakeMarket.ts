/** A deterministic, offline MarketSource so UI tests run the real crypto adapter. */
import { createCryptoAdapter } from "@/crypto/adapter";
import { browserStore } from "@/crypto/paper/storage";
import type { Instrument } from "@/crypto/core/types";
import type { Kline, MarketSource, StreamEvent } from "@/crypto/data/source";

const PRICES: Record<string, number> = { BTCUSDT: 50_000, ETHUSDT: 3_000 };
const STEP: Record<string, number> = { "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000 };

const instrument = (symbol: string): Instrument => ({
  symbol, kind: "perpetual", base: symbol.replace("USDT", ""), quote: "USDT",
  priceStep: 0.1, qtyStep: 0.001, minQty: 0.001, minNotional: 5, maxLeverage: 125, makerFee: 0.0002, takerFee: 0.0005,
});

export function fakeMarket(): MarketSource {
  let timer: ReturnType<typeof setInterval> | undefined;
  let emit: (event: StreamEvent) => void = () => {};
  const quote = (symbol: string) => ({ symbol, bid: PRICES[symbol]! - 0.5, ask: PRICES[symbol]! + 0.5 });
  return {
    instruments: async () => Object.keys(PRICES).map(instrument),
    async candles({ symbol, timeframe, limit = 500, from, to }) {
      const step = STEP[timeframe] ?? 60_000;
      const end = Math.floor(Math.min(to ?? Date.now(), Date.now()) / step) * step;
      const bars: Kline[] = [];
      for (let time = end; bars.length < limit && (from == null || time >= from); time -= step) {
        if (to != null && time >= to) continue;
        const price = PRICES[symbol] ?? 100;
        bars.unshift({ time, open: price, high: price + 5, low: price - 5, close: price, volume: 10 });
      }
      return bars;
    },
    tickers: async () => [],
    quotes: async (symbols) => symbols.filter((s) => s in PRICES).map(quote),
    fundingHistory: async () => [],
    connect(onEvent, onState) {
      emit = onEvent;
      onState("connected");
      timer = setInterval(() => Object.keys(PRICES).forEach((s) => emit({ type: "quote", ...quote(s) })), 100);
    },
    want: () => {},
    disconnect: () => clearInterval(timer),
  };
}

export const createTestAdapter = () => createCryptoAdapter({ source: fakeMarket(), store: browserStore() });
