import { beforeEach, describe, expect, it } from "vitest";
import * as engine from "../services/demo/engine.ts";

const price = 60_000;

describe("demo engine order safety", () => {
  beforeEach(() => {
    engine.__resetForTests();
    engine.mark("BTCUSD", price);
  });
  const limit = (p: number, quantity: number) =>
    engine.placeOrder({ accountId: engine.getAccount().id, symbol: "BTCUSD", side: "BUY", type: "LIMIT", quantity, price: p });

  it("checks margin for a limit order that is marketable on arrival", () => {
    expect(() => limit(price * 2, 1000)).toThrow(/margin/i);
  });

  it("does not let orders triggering on one tick overdraw the margin together", () => {
    limit(price - 100, 150);
    expect(() => limit(price - 100, 150)).toThrow(/margin/i);
    engine.mark("BTCUSD", price - 200);
    expect(engine.getAccount().freeMargin).toBeGreaterThanOrEqual(0);
  });

  it("leaves the order untouched when a modification is rejected", () => {
    const o = engine.placeOrder({
      accountId: engine.getAccount().id, symbol: "BTCUSD", side: "BUY", type: "LIMIT", quantity: 0.1, price: 59_000, stopLoss: 58_000,
    });
    expect(() => engine.modifyOrder(o.id, { price: 57_000 })).toThrow();
    expect(engine.getOrders().find((x) => x.id === o.id)?.price).toBe(59_000);
  });

  it("moves a stop order's trigger", () => {
    const o = engine.placeOrder({ accountId: engine.getAccount().id, symbol: "BTCUSD", side: "BUY", type: "STOP", quantity: 0.1, stopPrice: 61_000 });
    expect(engine.modifyOrder(o.id, { stopPrice: 62_000 }).stopPrice).toBe(62_000);
    expect(() => engine.modifyOrder(o.id, { stopPrice: 50_000 })).toThrow();
  });
});
