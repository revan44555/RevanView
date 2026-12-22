import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetForTests,
  cancelOrder,
  getAccount,
  getPositions,
  mark,
  placeOrder,
} from "./engine.ts";

describe("paper-trading risk controls", () => {
  beforeEach(() => {
    __resetForTests();
    mark("BTCUSD", 100);
  });

  it("rejects orders submitted for a different account", () => {
    expect(() => placeOrder({
      accountId: "another-account",
      symbol: "BTCUSD",
      side: "BUY",
      type: "MARKET",
      quantity: 1,
    })).toThrow(/account not found/i);
    expect(getPositions()).toHaveLength(0);
    expect(getAccount().balance).toBe(100_000);
  });

  it("reserves free margin for pending orders and releases it on cancel", () => {
    const order = placeOrder({
      accountId: getAccount().id,
      symbol: "BTCUSD",
      side: "BUY",
      type: "LIMIT",
      quantity: 100,
      price: 90,
    });
    expect(order.status).toBe("PENDING");
    expect(getAccount().freeMargin).toBeLessThan(100_000);
    cancelOrder(order.id);
    expect(getAccount().freeMargin).toBe(100_000);
  });

  it("applies adverse spread/slippage and taker commission to market fills", () => {
    placeOrder({
      accountId: getAccount().id,
      symbol: "BTCUSD",
      side: "BUY",
      type: "MARKET",
      quantity: 1,
    });
    expect(getPositions()[0]!.entryPrice).toBeGreaterThan(100);
    expect(getAccount().balance).toBeLessThan(100_000);
  });

  it("liquidates positions when equity falls below maintenance margin", () => {
    placeOrder({
      accountId: getAccount().id,
      symbol: "BTCUSD",
      side: "BUY",
      type: "MARKET",
      quantity: 94_000,
    });
    expect(getPositions()).toHaveLength(1);
    mark("BTCUSD", 99);
    expect(getPositions()).toHaveLength(0);
  });
});
