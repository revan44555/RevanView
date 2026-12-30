import { describe, expect, it, vi } from "vitest";
import { marketOf } from "../markets.ts";
import { Engine, emptyState } from "../core/engine.ts";
import { parseSpotInstrument, parseSpotStream } from "./binanceSpot.ts";
import { parseCoinmInstrument } from "./binanceCoinm.ts";
import { combineMarkets } from "./multi.ts";
import type { MarketSource, SourceState } from "./source.ts";

const filters = [
  { filterType: "PRICE_FILTER", tickSize: "0.01" },
  { filterType: "LOT_SIZE", stepSize: "0.001", minQty: "0.001" },
  { filterType: "NOTIONAL", minNotional: "5" },
];
const spot = parseSpotInstrument({ symbol: "BTCUSDT", status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", filters })!;
const inverse = parseCoinmInstrument({ symbol: "BTCUSD_PERP", contractStatus: "TRADING", contractType: "PERPETUAL", baseAsset: "BTC", quoteAsset: "USD", filters })!;

function engine(price = 100) {
  const instruments = [spot, inverse];
  const e = new Engine({ instrument: (s) => instruments.find((i) => i.symbol === s) }, emptyState(1000));
  e.update(spot.symbol, { bid: price, ask: price, last: price });
  e.update(inverse.symbol, { bid: price, ask: price, last: price });
  return e;
}
const order = { symbol: "BTCUSDT.S", type: "MARKET" as const, quantity: 2 };

describe("markets", () => {
  it("reads the market from the name", () => {
    expect(["BTCUSDT", "BTCUSDT.S", "BTCUSD_PERP"].map(marketOf)).toEqual(["usdm", "spot", "coinm"]);
  });

  it("renames spot pairs and reads their nameless book tickers", () => {
    expect(spot.symbol).toBe("BTCUSDT.S");
    expect(parseSpotStream({ u: 1, s: "BTCUSDT", b: "9", a: "10" })).toEqual([{ type: "quote", symbol: "BTCUSDT.S", bid: 9, ask: 10 }]);
  });

  it("pays for spot in full and values it at the last price", () => {
    const e = engine();
    e.place({ ...order, side: "BUY" });
    expect(e.state.positions["BTCUSDT.S"]).toMatchObject({ quantity: 2, leverage: 1, marginMode: "isolated" });
    expect(e.account().available).toBeCloseTo(799.8, 6);
    e.update(spot.symbol, { bid: 110, ask: 110, last: 110 });
    expect(e.account().unrealized).toBeCloseTo(20, 6);
    expect(e.liquidationPriceOf(spot.symbol)).toBeNull();
    // Even a crash cannot liquidate what was paid for.
    e.update(spot.symbol, { bid: 1, ask: 1, last: 1 });
    expect(e.state.positions["BTCUSDT.S"]).toBeDefined();
  });

  it("never sells spot short", () => {
    const e = engine();
    expect(() => e.place({ ...order, side: "SELL" })).toThrow(/açığa satış/);
    e.place({ ...order, side: "BUY" });
    expect(() => e.place({ ...order, side: "SELL", quantity: 3 })).toThrow(/En fazla 2/);
    e.place({ ...order, side: "SELL" });
    expect(e.state.positions["BTCUSDT.S"]).toBeUndefined();
  });

  it("does not trade inverse contracts", () => {
    expect(() => engine().place({ symbol: inverse.symbol, side: "BUY", type: "MARKET", quantity: 1 })).toThrow(/COIN-M/);
  });

  it("sends each symbol to its own market and survives a market that is down", async () => {
    let states: Record<string, (s: SourceState) => void> = {};
    const fake = (name: string, fail = false): MarketSource => ({
      instruments: () => (fail ? Promise.reject(new Error("down")) : Promise.resolve([])),
      candles: vi.fn(() => Promise.resolve([])),
      tickers: () => Promise.resolve([]),
      quotes: () => Promise.resolve([]),
      fundingHistory: () => Promise.resolve([]),
      connect: (_e, onState) => void (states = { ...states, [name]: onState }),
      want: vi.fn(),
      disconnect: () => {},
    });
    const sources = { usdm: fake("usdm"), spot: fake("spot", true), coinm: fake("coinm") };
    const all = combineMarkets(sources);
    await expect(all.instruments()).resolves.toEqual([]);
    await all.candles({ symbol: "BTCUSDT.S", timeframe: "1m" });
    expect(sources.spot.candles).toHaveBeenCalled();
    expect(sources.usdm.candles).not.toHaveBeenCalled();

    const seen: SourceState[] = [];
    all.connect(() => {}, (s) => seen.push(s));
    all.want({ quotes: ["BTCUSDT"], trades: [], candles: [] });
    states.usdm!("connected");
    states.spot!("reconnecting");
    expect(seen.at(-1)).toBe("connected");
    all.want({ quotes: ["BTCUSDT", "BTCUSDT.S"], trades: [], candles: [] });
    states.spot!("reconnecting");
    expect(seen.at(-1)).toBe("reconnecting");
  });
});
