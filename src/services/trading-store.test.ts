import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Account, Order, Position } from "./schemas.ts";

vi.mock("./api.ts", () => ({
  api: {
    getMyAccounts: vi.fn(),
    getPositions: vi.fn(),
    getOrders: vi.fn(),
    getSymbols: vi.fn(),
  },
}));

vi.mock("./ws.ts", () => ({
  wsClient: {
    subscribeAccounts: vi.fn(),
    state: "disconnected",
    onStateChange: vi.fn(),
  },
}));

import { api } from "./api.ts";
import { useTradingStore } from "./trading-store.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("trading store account request guards", () => {
  beforeEach(() => {
    useTradingStore.getState().invalidateAccountRequests();
    useTradingStore.setState({
      activeAccountId: "account-a",
      accounts: [],
      positions: [],
      orders: [],
    });
    vi.mocked(api.getMyAccounts).mockReset();
    vi.mocked(api.getPositions).mockReset();
    vi.mocked(api.getOrders).mockReset();
  });

  it("does not let a late positions response replace the newly selected account", async () => {
    const oldRequest = deferred<Position[]>();
    const newRequest = deferred<Position[]>();
    vi.mocked(api.getPositions).mockImplementation((id) =>
      id === "account-a" ? oldRequest.promise : newRequest.promise,
    );

    const oldLoad = useTradingStore.getState().loadPositions();
    useTradingStore.getState().setActiveAccount("account-b");
    const newLoad = useTradingStore.getState().loadPositions();

    newRequest.resolve([{ id: "position-b" }] as Position[]);
    await newLoad;
    oldRequest.resolve([{ id: "position-a" }] as Position[]);
    await oldLoad;

    expect(useTradingStore.getState().positions).toEqual([{ id: "position-b" }]);
  });

  it("does not let a late orders response replace the newly selected account", async () => {
    const oldRequest = deferred<Order[]>();
    const newRequest = deferred<Order[]>();
    vi.mocked(api.getOrders).mockImplementation((id) =>
      id === "account-a" ? oldRequest.promise : newRequest.promise,
    );

    const oldLoad = useTradingStore.getState().loadOrders();
    useTradingStore.getState().setActiveAccount("account-b");
    const newLoad = useTradingStore.getState().loadOrders();

    newRequest.resolve([{ id: "order-b" }] as Order[]);
    await newLoad;
    oldRequest.resolve([{ id: "order-a" }] as Order[]);
    await oldLoad;

    expect(useTradingStore.getState().orders).toEqual([{ id: "order-b" }]);
  });

  it("ignores an accounts response invalidated by wallet disconnect", async () => {
    const request = deferred<Account[]>();
    vi.mocked(api.getMyAccounts).mockReturnValue(request.promise);

    const load = useTradingStore.getState().loadAccounts();
    useTradingStore.getState().invalidateAccountRequests();
    request.resolve([{ id: "old-wallet-account" }] as Account[]);
    await load;

    expect(useTradingStore.getState().accounts).toEqual([]);
  });

  it("clears the previous wallet's account data before the next wallet loads", () => {
    useTradingStore.setState({
      activeAccountId: "old-account",
      accounts: [{ id: "old-account" }] as Account[],
      positions: [{ id: "old-position" }] as Position[],
      orders: [{ id: "old-order" }] as Order[],
    });

    useTradingStore.getState().clearAccountState();

    expect(useTradingStore.getState()).toMatchObject({
      activeAccountId: null,
      accounts: [],
      positions: [],
      orders: [],
    });
  });

  it("clears account-specific data immediately when the active account changes", () => {
    useTradingStore.setState({
      positions: [{ id: "old-position" }] as Position[],
      orders: [{ id: "old-order" }] as Order[],
    });

    useTradingStore.getState().setActiveAccount("account-b");

    expect(useTradingStore.getState().positions).toEqual([]);
    expect(useTradingStore.getState().orders).toEqual([]);
  });
});
