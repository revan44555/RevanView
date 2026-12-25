import { create } from "zustand";
import { api } from "./api.ts";
import { wsClient } from "./ws.ts";
import type { Account, Order, Position, Symbol } from "./schemas.ts";
import { safeStorage } from "../lib/safe-storage.ts";

// ── Trading Store ───────────────────────────────────────────
interface CandleBar {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  timestamp: number;
}

export type TickEntry = {
  bid: number;
  ask: number;
  timestamp: number;
  /** Pre-formatted with symbol-correct decimal places — avoids toFixed() during renders */
  bidFmt: string;
  askFmt: string;
};

// RAF tick buffers — batch all WS ticks arriving in one frame into a single set()
const _pendingTicks = new Map<string, TickEntry>();
let _tickRafId: number | null = null;
const _pendingLiveTicks = new Map<string, TickEntry>();
let _liveTickRafId: number | null = null;

// Request generations prevent responses for a previous wallet/account from
// overwriting the currently selected account's data.
let _accountsRequestId = 0;
let _positionsRequestId = 0;
let _ordersRequestId = 0;

/** Per-symbol decimal precision cache — populated on first tick, avoids O(n) symbol lookup per tick */
const _symbolDecimals = new Map<string, number>();
function _pipDecimals(tickSize?: number | null): number {
  if (!tickSize || !Number.isFinite(tickSize) || tickSize <= 0) return 5;
  // toFixed(20) normalises exponent notation (1e-7 → "0.00000010000000000000")
  // that String() would otherwise hand back with no decimal point at all.
  const fixed = tickSize.toFixed(20).replace(/0+$/, "");
  const dot = fixed.indexOf(".");
  if (dot < 0) return 0;
  return Math.min(10, fixed.length - dot - 1);
}

interface TradingState {
  activeAccountId: string | null;
  accounts: Account[];
  positions: Position[];
  orders: Order[];
  symbols: Symbol[];
  selectedSymbol: string;
  /** Delayed ticks — HFT lag applied; what the account "sees" */
  ticks: Record<string, TickEntry>;
  /** Live (undelayed) ticks — pushed as HftLiveTick by ws-handler for HFT clients.
   *  Empty for non-HFT users. Replaces the 500ms REST poll for gap detection. */
  liveTicks: Record<string, TickEntry>;
  /** Latest WS candle update keyed by "symbol:timeframe" */
  liveCandleUpdates: Record<string, CandleBar>;
  /** Monotonic counter bumped on each ReplayStateChanged event — included in
   *  the candle query key so React Query treats every replay session as a
   *  brand-new query, eliminating any stale-data / structural-sharing issues. */
  replayVersion: number;
  /** Whether the market-data adapter is currently in replay mode (started, paused, or playing). */
  isReplaying: boolean;
  /** True only when replay is active but paused. */
  replayPaused: boolean;
  /** Current playback speed multiplier. */
  replaySpeed: number;
  /** Cursor position in the replay timeline (epoch ms). */
  replayCursorTimestamp: number | null;
  /** Session date (YYYY-MM-DD) of the active replay, set when replay starts. */
  replaySessionDate: string | null;

  setActiveAccount: (id: string) => void;
  clearAccountState: () => void;
  invalidateAccountRequests: () => void;
  loadAccounts: () => Promise<void>;
  updateAccountInStore: (updated: Partial<Account> & Pick<Account, "id">) => void;
  loadPositions: () => Promise<void>;
  loadOrders: () => Promise<void>;
  loadSymbols: () => Promise<void>;
  updateTick: (symbolName: string, bid: number, ask: number, timestamp: number) => void;
  updateLiveTick: (symbolName: string, bid: number, ask: number, timestamp: number) => void;
  updateCandleFromWs: (symbol: string, timeframe: string, bar: CandleBar) => void;
  setSelectedSymbol: (symbol: string) => void;
  setPositions: (positions: Position[]) => void;
  setOrders: (orders: Order[]) => void;
  setReplaySessionDate: (date: string | null) => void;
  /** Bump replay version and update replay state — call on ReplayStateChanged WS events */
  onReplayStateChanged: (
    action: string,
    opts?: { speed?: number; cursorTimestamp?: number },
  ) => void;
}

export const useTradingStore = create<TradingState>((set, get) => ({
  activeAccountId: safeStorage.getItem("active_account"),
  accounts: [],
  positions: [],
  orders: [],
  symbols: [],
  selectedSymbol: "BTCUSD",
  ticks: {},
  liveTicks: {},
  liveCandleUpdates: {},
  replayVersion: 0,
  isReplaying: false,
  replayPaused: false,
  replaySpeed: 1,
  replayCursorTimestamp: null,
  replaySessionDate: null,

  setActiveAccount: (id) => {
    if (get().activeAccountId !== id) {
      _positionsRequestId += 1;
      _ordersRequestId += 1;
      set({ activeAccountId: id, positions: [], orders: [] });
    }
    safeStorage.setItem("active_account", id);
  },

  clearAccountState: () => {
    _accountsRequestId += 1;
    _positionsRequestId += 1;
    _ordersRequestId += 1;
    safeStorage.removeItem("active_account");
    set({ activeAccountId: null, accounts: [], positions: [], orders: [] });
  },

  invalidateAccountRequests: () => {
    _accountsRequestId += 1;
    _positionsRequestId += 1;
    _ordersRequestId += 1;
  },

  loadAccounts: async () => {
    const requestId = ++_accountsRequestId;
    const accounts = await api.getMyAccounts();
    if (requestId !== _accountsRequestId) return;
    set({ accounts });
    // No account left: nothing on screen may still belong to the old one.
    if (accounts.length === 0 && get().activeAccountId) {
      safeStorage.removeItem("active_account");
      set({ activeAccountId: null, positions: [], orders: [] });
    }
    const currentId = get().activeAccountId;
    // Auto-select first account if none selected OR if current selection isn't in the list
    const currentValid = currentId && accounts.some((account) => account.id === currentId);
    if (!currentValid && accounts.length > 0) {
      const firstAccountId = accounts[0]?.id;
      if (firstAccountId) get().setActiveAccount(firstAccountId);
    }
    // Register all account IDs with the WS client so EquityUpdated events are received
    wsClient.subscribeAccounts(accounts.map((account) => account.id));
  },

  updateAccountInStore: (updated) => {
    set((state) => ({
      accounts: state.accounts.map((account) =>
        account.id === updated.id ? { ...account, ...updated } : account,
      ),
    }));
  },

  loadPositions: async () => {
    const id = get().activeAccountId;
    if (!id) {
      set({ positions: [] });
      return;
    }
    const requestId = ++_positionsRequestId;
    const positions = await api.getPositions(id);
    if (requestId !== _positionsRequestId || get().activeAccountId !== id) return;
    set({ positions });
  },

  loadOrders: async () => {
    const id = get().activeAccountId;
    if (!id) {
      set({ orders: [] });
      return;
    }
    const requestId = ++_ordersRequestId;
    const orders = await api.getOrders(id);
    if (requestId !== _ordersRequestId || get().activeAccountId !== id) return;
    set({ orders });
  },

  loadSymbols: async () => {
    const symbols = await api.getSymbols();
    set({ symbols });
    // Feeds name their markets differently: land on a real one (prefer BTC) once symbols load.
    if (symbols.length > 0) {
      const cur = get().selectedSymbol;
      if (!symbols.some((x) => x.name === cur)) {
        const pick = symbols.find((x) => x.name === "BTC" || x.name === "BTCUSDT") ?? symbols[0];
        if (pick) get().setSelectedSymbol(pick.name);
      }
    }
  },

  updateTick: (symbolName, bid, ask, timestamp) => {
    // Compare against both the pending RAF batch and committed state. Always
    // reject older events, even when their prices differ from the latest quote.
    const pending = _pendingTicks.get(symbolName);
    const committed = get().ticks[symbolName];
    const latest =
      pending && committed
        ? pending.timestamp >= committed.timestamp
          ? pending
          : committed
        : pending ?? committed;
    if (latest && timestamp < latest.timestamp) return;
    if (latest && timestamp === latest.timestamp && latest.bid === bid && latest.ask === ask)
      return;
    // 3. Resolve symbol-correct decimal precision (cached after first hit)
    if (!_symbolDecimals.has(symbolName)) {
      const sym = get().symbols.find((s) => s.name === symbolName);
      if (sym) _symbolDecimals.set(symbolName, _pipDecimals(sym.tickSize));
    }
    const decimals = _symbolDecimals.get(symbolName) ?? 5;
    _pendingTicks.set(symbolName, {
      bid,
      ask,
      timestamp,
      bidFmt: bid.toFixed(decimals),
      askFmt: ask.toFixed(decimals),
    });
    if (_tickRafId === null) {
      _tickRafId = requestAnimationFrame(() => {
        const updates = Object.fromEntries(_pendingTicks);
        // Clear BEFORE set() so any tick that arrives synchronously inside a Zustand
        // subscriber during set() goes into a fresh buffer and gets its own RAF.
        _pendingTicks.clear();
        _tickRafId = null;
        set((s) => ({ ticks: { ...s.ticks, ...updates } }));
      });
    }
  },

  updateLiveTick: (symbolName, bid, ask, timestamp) => {
    // Keep live ticks monotonic across both the pending RAF batch and
    // committed state; a delayed packet must never roll the quote backwards.
    const pending = _pendingLiveTicks.get(symbolName);
    const committed = get().liveTicks[symbolName];
    const latest =
      pending && committed
        ? pending.timestamp >= committed.timestamp
          ? pending
          : committed
        : pending ?? committed;
    if (latest && timestamp < latest.timestamp) return;
    if (latest && timestamp === latest.timestamp && latest.bid === bid && latest.ask === ask)
      return;
    if (!_symbolDecimals.has(symbolName)) {
      const sym = get().symbols.find((s) => s.name === symbolName);
      if (sym) _symbolDecimals.set(symbolName, _pipDecimals(sym.tickSize));
    }
    const decimals = _symbolDecimals.get(symbolName) ?? 5;
    _pendingLiveTicks.set(symbolName, {
      bid,
      ask,
      timestamp,
      bidFmt: bid.toFixed(decimals),
      askFmt: ask.toFixed(decimals),
    });
    if (_liveTickRafId === null) {
      _liveTickRafId = requestAnimationFrame(() => {
        const updates = Object.fromEntries(_pendingLiveTicks);
        _pendingLiveTicks.clear();
        _liveTickRafId = null;
        set((s) => ({ liveTicks: { ...s.liveTicks, ...updates } }));
      });
    }
  },

  updateCandleFromWs: (symbol, timeframe, bar) => {
    const key = `${symbol}:${timeframe}`;
    if (!Number.isFinite(bar.timestamp) || bar.timestamp <= 0) return;
    set((state) => {
      const previous = state.liveCandleUpdates[key];
      // Same-bucket updates are valid; an older bucket must never roll the
      // latest live candle backwards.
      if (previous && bar.timestamp < previous.timestamp) return state;
      return { liveCandleUpdates: { ...state.liveCandleUpdates, [key]: bar } };
    });
  },

  setSelectedSymbol: (symbol) =>
    set((state) =>
      state.selectedSymbol === symbol
        ? { selectedSymbol: symbol }
        : { selectedSymbol: symbol, liveCandleUpdates: {} },
    ),
  setPositions: (positions) => set({ positions }),
  setOrders: (orders) => set({ orders }),
  setReplaySessionDate: (date) => set({ replaySessionDate: date }),

  onReplayStateChanged: (action, opts) => {
    set((state) => nextReplayState(state, action, opts));
  },
}));

/**
 * Play/pause state after a replay action. Seek and speed changes must not
 * alter it — a seek while paused stays paused; only transport actions and
 * stop change the flag.
 */
function replayPausedAfter(action: string, prevPaused: boolean): boolean {
  if (action === "stopped" || action === "started" || action === "resumed") return false;
  if (action === "paused") return true;
  return prevPaused;
}

function nextReplayState(
  state: Pick<
    TradingState,
    "replayVersion" | "replayPaused" | "replaySpeed" | "replayCursorTimestamp" | "replaySessionDate"
  >,
  action: string,
  opts?: { speed?: number; cursorTimestamp?: number },
): Partial<TradingState> {
  const isStopped = action === "stopped";
  return {
    replayVersion: state.replayVersion + 1,
    isReplaying: !isStopped,
    replayPaused: replayPausedAfter(action, state.replayPaused),
    replaySpeed: isStopped ? 1 : (opts?.speed ?? state.replaySpeed),
    replayCursorTimestamp: isStopped
      ? null
      : (opts?.cursorTimestamp ?? state.replayCursorTimestamp),
    replaySessionDate: isStopped ? null : state.replaySessionDate,
    liveCandleUpdates: {},
  };
}

// Re-register account IDs on every WS (re)connect so sensitive-channel
// subscriptions (positions/orders/account/ledger) never go out with an empty
// accountIds filter after a reconnect, network blip, or token rotation.
let wasWsConnected = wsClient.state === "connected";
wsClient.onStateChange((state) => {
  if (state === "connected" && !wasWsConnected) {
    const accountIds = useTradingStore.getState().accounts.map((a) => a.id);
    if (accountIds.length > 0) wsClient.subscribeAccounts(accountIds);
  }
  wasWsConnected = state === "connected";
});
