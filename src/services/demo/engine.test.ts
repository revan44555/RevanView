import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetForTests,
  cancelOrder,
  getAccount,
  getFills,
  getPositions,
  mark,
  placeOrder,
} from "./engine.ts";

describe("paper-trading risk controls", () => {
  beforeEach(() => {
    __resetForTests();
    mark("BTCUSD", 100);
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

  it("charges maker commission when a take-profit limit exit is triggered", () => {
    placeOrder({
      accountId: getAccount().id,
      symbol: "BTCUSD",
      side: "BUY",
      type: "MARKET",
      quantity: 1,
      takeProfit: 101,
    });
    mark("BTCUSD", 102);

    const exitFill = getFills()[0]!;
    expect(exitFill.price).toBe(101);
    expect(exitFill.commission).toBe(Math.round(exitFill.price * exitFill.quantity * 0.0002 * 100) / 100);
    expect(exitFill.commission).toBeLessThan(exitFill.price * exitFill.quantity * 0.0005);
    expect(getPositions()).toHaveLength(0);
  });

  it("does not restore persisted trading records owned by another account", async () => {
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    };
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });

    try {
      __resetForTests();
      mark("BTCUSD", 100);
      placeOrder({
        accountId: getAccount().id,
        symbol: "BTCUSD",
        side: "BUY",
        type: "MARKET",
        quantity: 1,
      });

      const raw = storage.getItem("revanview:paper-trading:v1");
      expect(raw).not.toBeNull();
      const persisted = JSON.parse(raw!) as {
        positions: Array<{ accountId: string }>;
        orders: Array<{ accountId: string }>;
        fills: Array<{ accountId: string }>;
      };
      persisted.positions[0]!.accountId = "foreign-account";
      persisted.orders[0]!.accountId = "foreign-account";
      persisted.fills[0]!.accountId = "foreign-account";
      storage.setItem("revanview:paper-trading:v1", JSON.stringify(persisted));

      vi.resetModules();
      const restoredEngine = await import("./engine.ts");
      expect(restoredEngine.getPositions()).toHaveLength(0);
      expect(restoredEngine.getOrders()).toHaveLength(0);
      expect(restoredEngine.getFills()).toHaveLength(0);
    } finally {
      if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("restores legacy v1 records using schema defaults for fields added later", async () => {
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    };
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });

    try {
      __resetForTests();
      mark("BTCUSD", 100);
      placeOrder({
        accountId: getAccount().id,
        symbol: "BTCUSD",
        side: "BUY",
        type: "MARKET",
        quantity: 1,
      });

      const raw = storage.getItem("revanview:paper-trading:v1");
      expect(raw).not.toBeNull();
      const persisted = JSON.parse(raw!) as {
        account: Record<string, unknown>;
        positions: Array<Record<string, unknown>>;
      };
      delete persisted.account.isHftMode;
      delete persisted.positions[0]!.currentPrice;
      delete persisted.positions[0]!.margin;
      delete persisted.positions[0]!.entryCommission;
      storage.setItem("revanview:paper-trading:v1", JSON.stringify(persisted));

      vi.resetModules();
      const restoredEngine = await import("./engine.ts");
      expect(restoredEngine.getAccount().isHftMode).toBe(false);
      expect(restoredEngine.getPositions()).toHaveLength(1);
      expect(restoredEngine.getPositions()[0]!.margin).toBe(0);
      expect(restoredEngine.getPositions()[0]!.entryCommission).toBeUndefined();
      expect(restoredEngine.getPositions()[0]!.currentPrice).toBe(100);
    } finally {
      if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("ignores an unsupported future persistence version without restoring its records", async () => {
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    };
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });

    try {
      __resetForTests();
      mark("BTCUSD", 100);
      placeOrder({
        accountId: getAccount().id,
        symbol: "BTCUSD",
        side: "BUY",
        type: "MARKET",
        quantity: 1,
      });

      const raw = storage.getItem("revanview:paper-trading:v1");
      expect(raw).not.toBeNull();
      const persisted = JSON.parse(raw!) as { version: number };
      persisted.version = 999;
      storage.setItem("revanview:paper-trading:v1", JSON.stringify(persisted));

      vi.resetModules();
      const restoredEngine = await import("./engine.ts");
      expect(restoredEngine.getPositions()).toHaveLength(0);
      expect(restoredEngine.getAccount().balance).toBe(100_000);
      // Unknown-version data is left untouched rather than destructively rewritten.
      expect(JSON.parse(storage.getItem("revanview:paper-trading:v1")!).version).toBe(999);
    } finally {
      if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("ignores malformed persisted JSON without crashing or overwriting it", async () => {
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const values = new Map<string, string>([["revanview:paper-trading:v1", "{invalid json"]]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    };
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });

    try {
      vi.resetModules();
      const restoredEngine = await import("./engine.ts");
      expect(restoredEngine.getAccount().balance).toBe(100_000);
      expect(restoredEngine.getPositions()).toHaveLength(0);
      expect(storage.getItem("revanview:paper-trading:v1")).toBe("{invalid json");
      expect(warning).toHaveBeenCalledWith(
        "[demo] Ignoring invalid persisted paper-trading state:",
        expect.any(SyntaxError),
      );
    } finally {
      warning.mockRestore();
      if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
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
