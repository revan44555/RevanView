import { beforeEach, describe, expect, it } from "vitest";
import { createCryptoAdapter } from "../adapter.ts";
import { emptyState } from "../core/engine.ts";
import { browserAccounts, FIRST_ACCOUNT_ID } from "./accounts.ts";
import { STATE_KEY } from "./storage.ts";
import { fakeMarket } from "../../__tests__/support/fakeMarket.ts";

const adapter = async () => {
  const made = await createCryptoAdapter({ source: fakeMarket(), elect: (become) => (become(), () => {}) });
  made.marketData.connect?.();
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { made, accounts: made.trading!.demoAccounts!, trading: made.trading! };
};
const buy = { accountId: "", symbol: "BTCUSDT", side: "BUY" as const, type: "LIMIT" as const, quantity: 0.01, price: 1000 };

describe("demo accounts", () => {
  beforeEach(() => localStorage.clear());

  it("starts with no account and refuses to trade without one", async () => {
    const { accounts, trading } = await adapter();
    expect(accounts.list()).toEqual([]);
    expect(await trading.getAccounts()).toEqual([]);
    await expect(trading.placeOrder(buy)).rejects.toMatchObject({ code: "NO_ACCOUNT" });
  });

  it("keeps each account's balance and orders apart", async () => {
    const { accounts, trading } = await adapter();
    accounts.create({ name: "Bir", balance: 5000, leverage: 20, marginMode: "isolated" });
    await trading.placeOrder(buy);
    expect(trading.derivatives!.terms("BTCUSDT")).toMatchObject({ leverage: 20, marginMode: "isolated" });

    accounts.create({ name: "", balance: 250, leverage: 5, marginMode: "cross" });
    expect(accounts.list().map((a) => [a.name, a.balance, a.active])).toEqual([["Bir", 5000, false], ["Hesap 2", 250, true]]);
    expect(await trading.getOrders("")).toEqual([]);

    accounts.select(accounts.list()[0]!.id);
    expect(await trading.getOrders("")).toHaveLength(1);
    trading.derivatives!.reset();
    expect((await trading.getAccounts())[0]).toMatchObject({ balance: 5000 });
    expect(await trading.getOrders("")).toEqual([]);

    accounts.remove(accounts.list()[0]!.id);
    accounts.remove(accounts.list()[0]!.id);
    expect(await trading.getAccounts()).toEqual([]);
  });

  it("rejects a balance that is not a sensible amount", async () => {
    const { accounts } = await adapter();
    expect(() => accounts.create({ name: "x", balance: 0, leverage: 10, marginMode: "cross" })).toThrow();
    expect(() => accounts.create({ name: "x", balance: Number.NaN, leverage: 10, marginMode: "cross" })).toThrow();
    expect(accounts.list()).toEqual([]);
  });

  it("keeps a traded account from the single-account days and drops an untouched one", () => {
    localStorage.setItem(STATE_KEY, JSON.stringify(emptyState()));
    expect(browserAccounts().list()).toEqual([]);

    localStorage.clear();
    const traded = { ...emptyState(98_000), orders: [{ id: "o" }] };
    localStorage.setItem(STATE_KEY, JSON.stringify(traded));
    const book = browserAccounts();
    expect(book.list().map((a) => a.id)).toEqual([FIRST_ACCOUNT_ID]);
    expect(book.load().wallet).toBe(98_000);
  });

  it("never writes one account's money into another after a switch elsewhere", () => {
    const here = browserAccounts();
    const first = here.create("a", emptyState(100));
    const state = here.load();
    const there = browserAccounts();
    there.create("b", emptyState(999));
    here.save(state);
    expect(there.peek(first).wallet).toBe(100);
    expect(there.load().wallet).toBe(999);
  });
});
