import { describe, expect, it } from "vitest";
import { createSession } from "./session.ts";
import { emptyState } from "../core/engine.ts";
import type { EngineState, Instrument } from "../core/types.ts";
import type { MarketSource, StreamEvent, SourceState, Subscription, Kline } from "../data/source.ts";
import { parseInstrument, parseStream } from "../data/binanceFutures.ts";
import { createCryptoAdapter } from "../adapter.ts";

const BTC: Instrument = {
  symbol: "BTCUSDT", kind: "perpetual", base: "BTC", quote: "USDT",
  priceStep: 0.1, qtyStep: 0.001, minQty: 0.001, minNotional: 5, maxLeverage: 125, makerFee: 0.0002, takerFee: 0.0005,
};

function fakeSource(bars: Kline[] = []) {
  let emit: (e: StreamEvent) => void = () => {};
  let state: (s: SourceState) => void = () => {};
  const wants: Subscription[] = [];
  const source: MarketSource = {
    instruments: async () => [BTC],
    candles: async () => bars,
    tickers: async () => [],
    quotes: async () => [],
    fundingHistory: async () => [],
    connect: (onEvent, onState) => { emit = onEvent; state = onState; },
    want: (s) => void wants.push(s),
    disconnect: () => {},
  };
  const quote = (price: number) => emit({ type: "quote", symbol: "BTCUSDT", bid: price - 1, ask: price + 1 });
  return { source, wants, quote, emit: (e: StreamEvent) => emit(e), state: (s: SourceState) => state(s) };
}

function memoryStore() {
  let saved: EngineState = emptyState();
  return { load: () => structuredClone(saved), save: (s: EngineState) => void (saved = structuredClone(s)), onExternalChange: () => () => {} };
}

const elect = (become: () => void) => { become(); return () => {}; };

describe("session", () => {
  it("persists orders, subscribes trades for held symbols and replays time closed", async () => {
    const store = memoryStore();
    let clock = 10 * 60_000;
    const first = fakeSource();
    const a = await createSession({ source: first.source, symbols: ["BTCUSDT"], store, now: () => clock, elect });
    a.start();
    await a.synced();
    first.quote(60_000);
    a.command((e) => e.place({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: 0.1, stopLoss: 59_000 }));
    expect(first.wants.at(-1)!.trades).toEqual(["BTCUSDT"]);
    a.stop();

    clock += 60 * 60_000;
    const later = fakeSource([{ time: 20 * 60_000, open: 59_500, high: 59_600, low: 58_000, close: 58_200, volume: 1 }]);
    const b = await createSession({ source: later.source, symbols: ["BTCUSDT"], store, now: () => clock, elect });
    b.start();
    await b.synced();
    expect(b.engine.state.positions).toEqual({});
    expect(b.engine.state.trades[0]!.exitPrice).toBe(59_000);
  });

  it("triggers on trades, not on the book, for held symbols", async () => {
    const fake = fakeSource();
    const s = await createSession({ source: fake.source, symbols: ["BTCUSDT"], store: memoryStore(), elect });
    s.start();
    await s.synced();
    fake.quote(60_000);
    s.command((e) => e.place({ symbol: "BTCUSDT", side: "BUY", type: "LIMIT", quantity: 0.1, price: 59_000 }));
    fake.quote(58_000);
    expect(s.engine.state.orders).toHaveLength(1);
    fake.emit({ type: "trade", symbol: "BTCUSDT", price: 58_990 });
    expect(s.engine.state.positions.BTCUSDT!.entryPrice).toBe(59_000);
  });
});

describe("crypto adapter", () => {
  it("reports positions, levels and closed trades in the terminal's shapes", async () => {
    const fake = fakeSource();
    const adapter = await createCryptoAdapter({ source: fake.source, store: memoryStore(), elect });
    adapter.marketData.connect!();
    await new Promise((r) => setTimeout(r, 0));
    fake.quote(60_000);
    const trading = adapter.trading!;
    const order = await trading.placeOrder({ accountId: "x", symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: 0.01, takeProfit: 62_000 });
    expect(order.status).toBe("FILLED");
    const [position] = await trading.getPositions("x");
    expect(position).toMatchObject({ symbolName: "BTCUSDT", side: "LONG", takeProfit: 62_000, leverage: 10 });
    expect((await trading.getOrders("x", "PENDING"))).toHaveLength(0);
    await trading.closePosition(position!.id);
    expect((await trading.getClosedPositions("x")).data).toHaveLength(1);
    adapter.marketData.disconnect!();
  });
});

describe("binance parsing", () => {
  it("reads filters and skips what is not a trading USDT perpetual", () => {
    const raw = {
      symbol: "BTCUSDT", status: "TRADING", contractType: "PERPETUAL", baseAsset: "BTC", quoteAsset: "USDT",
      filters: [{ filterType: "PRICE_FILTER", tickSize: "0.10" }, { filterType: "LOT_SIZE", stepSize: "0.001", minQty: "0.001" }, { filterType: "MIN_NOTIONAL", notional: "100" }],
    };
    expect(parseInstrument(raw)).toMatchObject({ priceStep: 0.1, qtyStep: 0.001, minNotional: 100 });
    expect(parseInstrument({ ...raw, contractType: "CURRENT_QUARTER" })).toBeNull();
  });

  it("turns stream payloads into events", () => {
    expect(parseStream([{ e: "markPriceUpdate", s: "BTCUSDT", p: "1", r: "0.0001", T: 5 }])).toEqual([
      { type: "mark", symbol: "BTCUSDT", price: 1, fundingRate: 0.0001, nextFundingAt: 5 },
    ]);
    expect(parseStream({ result: null, id: 1 })).toEqual([]);
  });
});

describe("two tabs", () => {
  it("tells a second tab about a position closed in the first", async () => {
    const shared = memoryStore();
    let changed = () => {};
    const watched = { ...shared, onExternalChange: (handler: () => void) => ((changed = handler), () => {}) };
    const fake = fakeSource();
    const first = await createSession({ source: fake.source, symbols: ["BTCUSDT"], store: shared, elect });
    first.start();
    await new Promise((r) => setTimeout(r, 0));
    fake.emit({ type: "quote", symbol: "BTCUSDT", bid: 60_000, ask: 60_000 });
    first.command((e) => e.place({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: 0.01 }));
    const second = fakeSource();
    const adapter = await createCryptoAdapter({ source: second.source, store: watched, elect: () => () => {} });
    const seen: string[] = [];
    adapter.trading!.subscribe!((event) => seen.push(event.type));
    adapter.marketData.connect!();
    first.command((e) => e.close("BTCUSDT"));
    changed();
    expect(seen).toContain("position.closed");
    adapter.marketData.disconnect!();
    first.stop();
  });
});
