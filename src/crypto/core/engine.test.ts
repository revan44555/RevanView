import { describe, expect, it } from "vitest";
import { Engine, emptyState } from "./engine.ts";
import { buildTiers, liquidationPrice, maintenanceMargin } from "./risk.ts";
import type { EngineEvent, Instrument, OrderRequest } from "./types.ts";

const BTC: Instrument = {
  symbol: "BTCUSDT", kind: "perpetual", base: "BTC", quote: "USDT",
  priceStep: 0.1, qtyStep: 0.001, minQty: 0.001, minNotional: 5, maxLeverage: 125, makerFee: 0.0002, takerFee: 0.0005,
};
const PEPE: Instrument = { ...BTC, symbol: "1000PEPEUSDT", base: "1000PEPE", priceStep: 0.0000001, qtyStep: 1, minQty: 1 };

function setup(wallet = 100_000, price = 60_000) {
  const events: EngineEvent[] = [];
  let clock = 1_000;
  const engine = new Engine({ instrument: (s) => [BTC, PEPE].find((i) => i.symbol === s), now: () => (clock += 1) }, emptyState(wallet));
  engine.subscribe((e) => events.push(e));
  const tick = (p: number) => engine.update("BTCUSDT", { bid: p - 0.5, ask: p + 0.5, last: p, mark: p });
  tick(price);
  const order = (o: Partial<OrderRequest> = {}) => engine.place({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: 1, ...o });
  return { engine, events, tick, order, pos: () => engine.state.positions.BTCUSDT };
}

describe("fills", () => {
  it("fills market orders at the ask or bid and charges the taker fee", () => {
    const { engine, order, pos } = setup();
    order();
    expect(pos()!.entryPrice).toBe(60_000.5);
    expect(engine.state.wallet).toBeCloseTo(100_000 - 60_000.5 * 0.0005, 6);
  });

  it("fills a resting limit at its own price when the market jumps through it", () => {
    const { tick, order, pos } = setup();
    order({ type: "LIMIT", price: 59_000 });
    expect(pos()).toBeUndefined();
    tick(55_000);
    expect(pos()!.entryPrice).toBe(59_000);
  });

  it("nets an opposite order against the position and can flip it", () => {
    const { engine, order, pos } = setup();
    order();
    order({ side: "SELL" });
    expect(pos()).toBeUndefined();
    order();
    order({ side: "SELL", quantity: 1.5 });
    expect(pos()!.quantity).toBeCloseTo(-0.5, 9);
    expect(engine.state.trades).toHaveLength(2);
  });

  it("averages the entry and attributes fees to partial closes", () => {
    const { engine, tick, order, pos } = setup();
    order();
    tick(62_000);
    order();
    expect(pos()!.entryPrice).toBeCloseTo(61_000.5, 6);
    engine.close("BTCUSDT", 1);
    expect(engine.state.trades[0]).toMatchObject({ partial: true, quantity: 1 });
    engine.close("BTCUSDT");
    const net = engine.state.trades.reduce((s, t) => s + t.grossPnl - t.fees + t.funding, 0);
    expect(engine.state.wallet).toBeCloseTo(100_000 + net, 5);
  });

  it("has no arbitrary quantity cap for cheap coins", () => {
    const { engine } = setup();
    engine.update("1000PEPEUSDT", { bid: 0.0099, ask: 0.01 });
    engine.place({ symbol: "1000PEPEUSDT", side: "BUY", type: "MARKET", quantity: 5_000_000 });
    expect(engine.state.positions["1000PEPEUSDT"]!.quantity).toBe(5_000_000);
  });

  it("enforces step, minimum value and available margin", () => {
    const { order } = setup(100);
    expect(() => order({ quantity: 0.0004 })).toThrow(/Minimum quantity/);
    expect(() => order({ quantity: 1 })).toThrow(/available/);
    expect(order({ quantity: 0.0019 }).quantity).toBe(0.001);
  });

  it("rejects a trigger that is already passed and converts a stop-limit", () => {
    const { tick, order, engine, pos } = setup();
    expect(() => order({ type: "STOP_MARKET", stopPrice: 59_000 })).toThrow(/above/);
    order({ type: "STOP_LIMIT", stopPrice: 61_000, price: 60_500 });
    tick(61_500);
    expect(engine.state.orders[0]).toMatchObject({ type: "LIMIT" });
    tick(60_400);
    expect(pos()!.entryPrice).toBe(60_500);
  });

  it("moves an order and leaves it unchanged when the change is invalid", () => {
    const { engine, order } = setup();
    const placed = order({ type: "LIMIT", price: 59_000 });
    expect(() => engine.modifyOrder(placed.id, { quantity: 1000 })).toThrow();
    expect(engine.state.orders[0]!.quantity).toBe(1);
    engine.modifyOrder(placed.id, { price: 58_000 });
    expect(engine.state.orders[0]!.price).toBe(58_000);
  });
});

describe("take-profit and stop-loss", () => {
  it("attaches from the entry, closes the position and cancels the sibling", () => {
    const { engine, tick, order, pos } = setup();
    order({ takeProfit: 62_000, stopLoss: 58_000 });
    expect(engine.protectionOf("BTCUSDT")).toEqual({ takeProfit: 62_000, stopLoss: 58_000 });
    tick(62_100);
    expect(pos()).toBeUndefined();
    expect(engine.state.orders).toHaveLength(0);
  });

  it("can be moved and removed", () => {
    const { engine, order } = setup();
    order();
    engine.protect("BTCUSDT", { stopLoss: 59_000 });
    engine.protect("BTCUSDT", { stopLoss: 59_500 });
    expect(engine.state.orders).toHaveLength(1);
    engine.protect("BTCUSDT", { stopLoss: null });
    expect(engine.state.orders).toHaveLength(0);
  });
});

describe("lagging book", () => {
  it("never fills a triggered stop better than the trade that woke it", () => {
    const { engine, order, pos } = setup();
    order({ stopLoss: 59_000 });
    engine.update("BTCUSDT", { last: 55_000 });
    expect(pos()).toBeUndefined();
    expect(engine.state.trades[0]!.exitPrice).toBe(55_000);
  });
});

describe("risk", () => {
  const tiers = buildTiers([[50_000, 0.004, 125], [600_000, 0.005, 100]]);

  it("keeps maintenance continuous across brackets", () => {
    expect(maintenanceMargin(tiers, 50_000)).toBeCloseTo(maintenanceMargin(tiers, 50_000.01), 3);
  });

  it("solves the liquidation price for both directions", () => {
    for (const q of [1, -1]) {
      const p = liquidationPrice(tiers, q, 1000, 100)!;
      expect(100 + q * (p - 1000)).toBeCloseTo(maintenanceMargin(tiers, p), 6);
    }
  });

  it("loses only the isolated collateral", () => {
    const { engine, tick, order, events, pos } = setup();
    engine.configure("BTCUSDT", { leverage: 20, marginMode: "isolated" });
    order();
    const locked = pos()!.isolatedMargin;
    const after = engine.state.wallet;
    const liq = engine.liquidationPriceOf("BTCUSDT")!;
    tick(liq + 1);
    expect(pos()).toBeDefined();
    tick(liq - 1);
    expect(pos()).toBeUndefined();
    expect(engine.state.wallet).toBeCloseTo(after - locked, 6);
    expect(events.some((e) => e.type === "liquidation")).toBe(true);
  });

  it("liquidates cross positions against the whole wallet and never goes negative", () => {
    const { engine, tick, order, pos } = setup(1_000);
    engine.configure("BTCUSDT", { leverage: 50, marginMode: "cross" });
    order({ quantity: 0.5 });
    tick(10_000);
    expect(pos()).toBeUndefined();
    expect(engine.state.wallet).toBeGreaterThanOrEqual(0);
  });

  it("charges funding once per period", () => {
    const { engine, order } = setup();
    order();
    const before = engine.state.wallet;
    engine.applyFunding("BTCUSDT", 0.0001, 50_000);
    engine.applyFunding("BTCUSDT", 0.0001, 50_000);
    expect(engine.state.wallet).toBeCloseTo(before - 6, 6);
  });
});

describe("replaying time the app was closed", () => {
  it("triggers inside a bar at the level, and a gap at the open", () => {
    const a = setup();
    a.order({ stopLoss: 59_000 });
    a.engine.bar("BTCUSDT", { time: 60_000, open: 60_000, high: 60_100, low: 58_000, close: 58_500 });
    expect(a.engine.state.trades[0]!.exitPrice).toBe(59_000);

    const b = setup();
    b.order({ stopLoss: 59_000 });
    b.engine.bar("BTCUSDT", { time: 60_000, open: 57_000, high: 57_100, low: 56_900, close: 57_000 });
    expect(b.engine.state.trades[0]!.exitPrice).toBe(57_000);
  });

  it("assumes the harmful extreme came first", () => {
    const { engine, order } = setup();
    order({ takeProfit: 61_000, stopLoss: 59_000 });
    engine.bar("BTCUSDT", { time: 60_000, open: 60_000, high: 62_000, low: 58_000, close: 60_000 });
    expect(engine.state.trades[0]!.exitPrice).toBe(59_000);
  });
});
