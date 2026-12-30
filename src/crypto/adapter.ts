/** Maps the crypto session onto the terminal's adapter contract. */
import type { ConnectionState, MarketEvent, NewDemoAccount, OpenChartsAdapter, OrderModification, OrderTerms, TradingEvent } from "../adapter/types.ts";
import { safeStorage } from "../lib/safe-storage.ts";
import type { Account, ClosedPosition, Order, PlaceOrderInput, Position, Symbol } from "../services/schemas.ts";
import { emptyState, STARTING_BALANCE, type Engine } from "./core/engine.ts";
import { decimalsOf } from "./core/math.ts";
import { CryptoError, type EngineEvent, type EngineOrder, type EnginePosition, type Instrument, type OrderRequest } from "./core/types.ts";
import { createBinanceCoinm } from "./data/binanceCoinm.ts";
import { createBinanceFutures } from "./data/binanceFutures.ts";
import { createBinanceSpot } from "./data/binanceSpot.ts";
import { combineMarkets } from "./data/multi.ts";
import { MARKET_LABELS, marketOf } from "./markets.ts";
import type { MarketSource } from "./data/source.ts";
import { withCustomIntervals } from "./data/custom-intervals.ts";
import { browserAccounts, FIRST_ACCOUNT_ID, type AccountBook } from "./paper/accounts.ts";
import { liveBars } from "./data/live-bars.ts";
import { createSession, type SessionOptions } from "./paper/session.ts";

export const ACCOUNT_ID = FIRST_ACCOUNT_ID;
const CUSTOM_KEY = "rv-custom-pairs";
const TICK_MS = 250;
const ACCOUNT_MS = 500;

/** The pairs every visitor starts with. Cheap coins trade in thousands on futures. */
const DEFAULT_SYMBOLS: Array<[string, string]> = [
  ["BTC", "Bitcoin"], ["ETH", "Ethereum"], ["SOL", "Solana"], ["BNB", "BNB"], ["XRP", "XRP"], ["ADA", "Cardano"],
  ["DOGE", "Dogecoin"], ["TRX", "TRON"], ["TON", "Toncoin"], ["AVAX", "Avalanche"], ["LINK", "Chainlink"], ["DOT", "Polkadot"],
  ["LTC", "Litecoin"], ["BCH", "Bitcoin Cash"], ["SUI", "Sui"], ["NEAR", "NEAR"], ["APT", "Aptos"], ["ARB", "Arbitrum"],
  ["OP", "Optimism"], ["ATOM", "Cosmos"], ["UNI", "Uniswap"], ["AAVE", "Aave"], ["INJ", "Injective"], ["FIL", "Filecoin"],
  ["ETC", "Ethereum Classic"], ["ICP", "Internet Computer"], ["HBAR", "Hedera"], ["XLM", "Stellar"],
  ["1000SHIB", "Shiba Inu ×1000"], ["1000PEPE", "Pepe ×1000"],
];
const LABELS = new Map<string, string>([...DEFAULT_SYMBOLS.map(([base, label]): [string, string] => [`${base}USDT`, label]), ["BTCDOMUSDT", "BTC Dominans"]]);

function customSymbols(): string[] {
  try {
    const saved: unknown = JSON.parse(safeStorage.getItem(CUSTOM_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.map((p: { name?: unknown }) => String(p?.name)) : [];
  } catch {
    return [];
  }
}

const iso = (ms: number) => new Date(ms).toISOString();

function toOrder(o: EngineOrder, accountId: string): Order {
  return {
    id: o.id,
    accountId,
    symbolName: o.symbol,
    side: o.side,
    type: o.type === "MARKET" ? "MARKET" : o.type === "LIMIT" ? "LIMIT" : "STOP",
    quantity: o.quantity,
    price: o.price ?? null,
    stopPrice: o.stopPrice ?? null,
    takeProfit: o.takeProfit ?? null,
    stopLoss: o.stopLoss ?? null,
    status: o.status === "OPEN" ? "PENDING" : o.status,
    filledQuantity: o.status === "FILLED" ? o.quantity : 0,
    avgFillPrice: o.fillPrice ?? null,
    comment: o.reason ?? null,
    createdAt: iso(o.createdAt),
    updatedAt: iso(o.updatedAt),
  };
}

/** Take-profit and stop-loss show on their position, not in the order list. */
const listed = (o: EngineOrder) => !o.closePosition;

/** A level ten times the market is not a risk worth showing. */
const reachable = (level: number | null, mark: number) => (level != null && level < mark * 10 ? level : null);

function toPosition(engine: Engine, p: EnginePosition, accountId: string): Position {
  return {
    id: p.id,
    accountId,
    symbolName: p.symbol,
    side: p.quantity > 0 ? "LONG" : "SHORT",
    quantity: Math.abs(p.quantity),
    entryPrice: p.entryPrice,
    currentPrice: engine.markOf(p.symbol),
    unrealizedPnl: engine.unrealized(p),
    margin: engine.positionMargin(p),
    entryCommission: p.openFees,
    contractSize: 1,
    openedAt: iso(p.openedAt),
    leverage: p.leverage,
    marginMode: p.marginMode,
    liquidationPrice: reachable(engine.liquidationPriceOf(p.symbol), engine.markOf(p.symbol) ?? p.entryPrice),
    ...engine.protectionOf(p.symbol),
  };
}

function displayName(instrument: Instrument): string {
  const market = marketOf(instrument.symbol);
  if (market === "usdm") return LABELS.get(instrument.symbol) ?? instrument.base;
  return `${LABELS.get(`${instrument.base}USDT`) ?? instrument.base} · ${MARKET_LABELS[market]}`;
}

function toSymbol(instrument: Instrument, leverage: number): Symbol {
  return {
    id: instrument.symbol,
    name: instrument.symbol,
    displayName: displayName(instrument),
    category: "CRYPTO",
    contractSize: 1,
    tickSize: instrument.priceStep,
    tickValue: instrument.priceStep,
    marginPercent: 100 / leverage,
    maxLeverage: instrument.maxLeverage,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  };
}

/** A key that is absent keeps the order's value; null removes an attached TP or SL. */
function orderChanges(changes: OrderModification): Parameters<Engine["modifyOrder"]>[1] {
  return Object.fromEntries(
    Object.entries(changes)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, value ?? undefined]),
  );
}

function toRequest(input: PlaceOrderInput): OrderRequest {
  return {
    symbol: input.symbol,
    side: input.side,
    type: input.type === "STOP" ? "STOP_MARKET" : input.type,
    quantity: input.quantity,
    price: input.type === "LIMIT" || input.type === "STOP_LIMIT" ? input.price : undefined,
    stopPrice: input.type === "STOP" || input.type === "STOP_LIMIT" ? input.stopPrice : undefined,
    reduceOnly: input.reduceOnly,
    postOnly: input.postOnly,
    takeProfit: input.takeProfit,
    stopLoss: input.stopLoss,
  };
}

export interface CryptoAdapterOptions extends Omit<SessionOptions, "source" | "symbols"> {
  source?: MarketSource;
}

export async function createCryptoAdapter(options: CryptoAdapterOptions = {}): Promise<OpenChartsAdapter> {
  const source = withCustomIntervals(options.source ?? combineMarkets({ usdm: createBinanceFutures(), spot: createBinanceSpot(), coinm: createBinanceCoinm() }), options.now);
  const symbols = [...DEFAULT_SYMBOLS.map(([base]) => `${base}USDT`), "BTCDOMUSDT", ...customSymbols()];
  // A caller with its own store keeps one account; the browser gets the account book.
  const book: AccountBook | null = options.store ? null : browserAccounts();
  const session = await createSession({ ...options, ...(book ? { store: book } : {}), source, symbols });
  const engine = () => session.engine;
  const activeId = () => (book ? (book.current() ?? "") : ACCOUNT_ID);
  const order = (o: EngineOrder) => toOrder(o, activeId());
  const positionOf = (p: EnginePosition) => toPosition(engine(), p, activeId());
  const accountsChanged = new Set<() => void>();
  const announce = () => accountsChanged.forEach((handler) => handler());

  const handlers = new Set<(event: MarketEvent) => void>();
  const emit = (event: MarketEvent) => handlers.forEach((handler) => handler(event));

  // Screen updates are throttled; the engine already saw every price.
  const lastSent = new Map<string, number>();
  const waiting = new Map<string, { bid: number; ask: number }>();
  const tick = (symbol: string, bid: number, ask: number) => {
    const queued = waiting.has(symbol);
    const since = Date.now() - (lastSent.get(symbol) ?? 0);
    if (since >= TICK_MS && !queued) {
      lastSent.set(symbol, Date.now());
      emit({ type: "tick", symbol, bid, ask, timestamp: Date.now() });
      return;
    }
    waiting.set(symbol, { bid, ask });
    if (queued) return;
    setTimeout(() => {
      const latest = waiting.get(symbol)!;
      waiting.delete(symbol);
      lastSent.set(symbol, Date.now());
      emit({ type: "tick", symbol, ...latest, timestamp: Date.now() });
    }, TICK_MS - since);
  };

  const onBar = liveBars(({ symbol, timeframe, bar }) =>
    emit({ type: "candle", symbol, timeframe, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume, timestamp: bar.time }));

  session.onStream((event) => {
    if (event.type === "quote") tick(event.symbol, event.bid, event.ask);
    else onBar(event);
  });

  const snapshot = async () => {
    for (const q of await source.quotes(session.symbols())) {
      engine().update(q.symbol, { bid: q.bid, ask: q.ask, last: (q.bid + q.ask) / 2 });
      tick(q.symbol, q.bid, q.ask);
    }
  };

  const account = (): Account => {
    const a = engine().account();
    const now = new Date().toISOString();
    return {
      id: activeId(), userId: "local", templateId: "paper", label: book?.list().find((m) => m.id === activeId())?.name ?? "Paper USDT-M", status: "ACTIVE",
      balance: a.wallet, equity: a.equity, margin: a.used, freeMargin: a.available, phase: "LIVE",
      startDate: now, createdAt: now, updatedAt: now, isHftMode: false,
      template: { name: "Paper USDT-M", startingBalance: engine().state.startingBalance ?? STARTING_BALANCE, instrumentType: "CRYPTO" },
    };
  };

  const tradingHandlers = new Set<(event: TradingEvent) => void>();
  const send = (event: TradingEvent) => tradingHandlers.forEach((handler) => handler(event));
  const accountChanged = () => {
    if (!activeId()) return;
    const a = account();
    send({ type: "account.updated", accountId: a.id, equity: a.equity, balance: a.balance, freeMargin: a.freeMargin, marginUsed: a.margin });
  };

  const positionChanged = (p: EnginePosition, type: "position.opened" | "position.updated") => {
    const entity = positionOf(p);
    send({ type, accountId: activeId(), positionId: p.id, entity, unrealizedPnl: entity.unrealizedPnl, quantity: entity.quantity, averagePrice: entity.entryPrice });
  };

  session.subscribe((event: EngineEvent) => {
    if (event.type === "position") {
      if (event.change === "closed") send({ type: "position.closed", accountId: activeId(), positionId: event.position.id });
      else positionChanged(event.position, event.change === "opened" ? "position.opened" : "position.updated");
    } else if (event.type === "order") {
      const o = event.order;
      if (!listed(o)) return;
      const type = o.status === "OPEN" ? "order.placed" : o.status === "FILLED" ? "order.filled" : o.status === "CANCELED" ? "order.canceled" : "order.rejected";
      send({ type, accountId: activeId(), orderId: o.id, entity: order(o) });
      if (o.status === "REJECTED") send({ type: "notice", accountId: activeId(), level: "error", title: "Emir reddedildi", message: `${o.symbol}: ${o.reason ?? ""}` });
    } else if (event.type === "liquidation") {
      send({ type: "notice", accountId: activeId(), level: "error", title: "Likidasyon", message: `${event.symbols.join(", ")} pozisyonu likide edildi, kayıp ${event.loss.toFixed(2)} USDT` });
    }
    accountChanged();
  });

  // Another tab traded: tell this screen what changed.
  let shownId = activeId();
  session.onReload((before) => {
    // Another tab picked a different account: the screen reloads it whole.
    if (activeId() !== shownId) {
      shownId = activeId();
      announce();
      return;
    }
    const state = engine().state;
    const held = new Set(Object.values(state.positions).map((p) => p.id));
    const had = new Set(Object.values(before.positions).map((p) => p.id));
    for (const p of Object.values(before.positions)) {
      if (!held.has(p.id)) send({ type: "position.closed", accountId: activeId(), positionId: p.id });
    }
    for (const p of Object.values(state.positions)) positionChanged(p, had.has(p.id) ? "position.updated" : "position.opened");
    for (const o of state.orders.filter(listed)) send({ type: "order.placed", accountId: activeId(), orderId: o.id, entity: order(o) });
    const wasOpen = new Set(before.orders.map((o) => o.id));
    for (const o of state.done.filter(listed).filter((o) => wasOpen.has(o.id))) {
      send({ type: o.status === "FILLED" ? "order.filled" : "order.canceled", accountId: activeId(), orderId: o.id, entity: order(o) });
    }
    accountChanged();
  });

  // Mark prices move P&L without any engine event.
  let refresh: ReturnType<typeof setInterval> | null = null;
  const refreshAccount = () => {
    const open = Object.values(engine().state.positions);
    if (!open.length) return;
    for (const p of open) positionChanged(p, "position.updated");
    accountChanged();
  };

  const terms = (symbol: string): OrderTerms => {
    const instrument = session.instrument(symbol);
    if (!instrument) throw new CryptoError("UNKNOWN_SYMBOL", `Unknown symbol: ${symbol}`);
    const snapshotNow = engine().account();
    return {
      kind: instrument.kind,
      ...engine().settingsFor(symbol),
      maxLeverage: instrument.maxLeverage,
      quantityStep: instrument.qtyStep,
      quantityDecimals: decimalsOf(instrument.qtyStep),
      minQuantity: instrument.minQty,
      minNotional: instrument.minNotional,
      takerFee: instrument.takerFee,
      available: snapshotNow.available,
      baseAsset: instrument.base,
      quoteAsset: instrument.quote,
      positionQuantity: engine().state.positions[symbol]?.quantity ?? 0,
    };
  };

  const changeAccount = (apply: () => void) => {
    session.switchAccount(apply);
    shownId = activeId();
    announce();
  };

  const demoAccounts = book && {
    list: () =>
      book.list().map(({ id, name }) => {
        const active = id === activeId();
        const state = active ? engine().state : book.peek(id);
        const { leverage, marginMode } = state.defaults ?? { leverage: 10, marginMode: "cross" as const };
        return { id, name, active, leverage, marginMode, balance: state.wallet, startingBalance: state.startingBalance ?? STARTING_BALANCE };
      }),
    create({ name, balance, leverage, marginMode }: NewDemoAccount) {
      if (!(balance >= 1 && balance <= 1e9)) throw new CryptoError("BAD_BALANCE", "Bakiye 1 ile 1 milyar USDT arasında olmalı");
      if (!(leverage >= 1 && leverage <= 125)) throw new CryptoError("BAD_LEVERAGE", "Kaldıraç 1 ile 125 arasında olmalı");
      const title = name.trim().slice(0, 40) || `Hesap ${book.list().length + 1}`;
      changeAccount(() => book.create(title, { ...emptyState(balance), startingBalance: balance, defaults: { leverage: Math.round(leverage), marginMode } }));
    },
    select: (id: string) => changeAccount(() => book.select(id)),
    remove: (id: string) => changeAccount(() => book.remove(id)),
    subscribe(handler: () => void) {
      accountsChanged.add(handler);
      return () => accountsChanged.delete(handler);
    },
  };

  return {
    name: "crypto-paper",
    marketData: {
      catalog: {
        async list() {
          return (await source.tickers())
            .filter((t) => session.instrument(t.symbol))
            .map((t) => ({ name: t.symbol, price: t.price, changePct: t.changePct, volume: t.volume, market: marketOf(t.symbol) }))
            .sort((a, b) => b.volume - a.volume);
        },
        async add(name) {
          session.addSymbol(name);
          const saved = [...new Set([...customSymbols(), name])];
          safeStorage.setItem(CUSTOM_KEY, JSON.stringify(saved.map((n) => ({ name: n }))));
          await snapshot().catch(() => {});
        },
      },
      getSymbolInfo: async (symbol) => ({ ...(await source.info?.(symbol)), market: marketOf(symbol) }),
      getSymbols: () => Promise.resolve(session.symbols().map((s) => toSymbol(session.instrument(s)!, engine().settingsFor(s).leverage))),
      async getCandles({ symbol, timeframe, limit, fromMs, toMs }) {
        const bars = await source.candles({ symbol, timeframe, limit, from: fromMs, to: toMs });
        return bars.map((b) => ({ time: Math.floor(b.time / 1000), open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }));
      },
      async getQuote(symbol) {
        const prices = engine().prices(symbol);
        return prices?.bid ? { symbol, bid: prices.bid, ask: prices.ask, timestamp: Date.now() } : null;
      },
      subscribe(handler) {
        handlers.add(handler);
        return () => handlers.delete(handler);
      },
      subscribeCandles: (symbol, timeframe) => session.watchCandles(symbol, timeframe),
      connect() {
        session.start();
        void snapshot().catch(() => {});
        refresh ??= setInterval(refreshAccount, ACCOUNT_MS);
      },
      disconnect() {
        if (refresh) clearInterval(refresh);
        refresh = null;
        session.stop();
      },
      getConnectionState: (): ConnectionState => session.state(),
      onConnectionChange: (listener) => session.onState(listener),
    },

    trading: {
      ...(demoAccounts ? { demoAccounts } : {}),
      getAccounts: async () => (activeId() ? [account()] : []),
      getPositions: async () => Object.values(engine().state.positions).map(positionOf),
      getOrders: async (_accountId, status) =>
        [...engine().state.orders, ...engine().state.done].filter(listed).map(order).filter((o) => !status || o.status === status),
      async getClosedPositions(_accountId, page = 1) {
        const pageSize = 50;
        const rows = engine().state.trades;
        const start = (Math.max(1, Math.floor(page) || 1) - 1) * pageSize;
        const data: ClosedPosition[] = rows.slice(start, start + pageSize).map((t) => ({
          id: t.id, accountId: activeId(), symbolName: t.symbol, side: t.side, quantity: t.quantity,
          entryPrice: t.entryPrice, exitPrice: t.exitPrice, realizedPnl: t.grossPnl, commission: t.fees, swap: t.funding,
          openedAt: iso(t.openedAt), closedAt: iso(t.closedAt), isPartialClose: t.partial,
        }));
        return { data, total: rows.length, page, pageSize, totalPages: Math.max(1, Math.ceil(rows.length / pageSize)) };
      },
      placeOrder: async (input) => order(session.command((e) => e.place(toRequest(input)))),
      modifyOrder: async (id, changes) => order(session.command((e) => e.modifyOrder(id, orderChanges(changes)))),
      cancelOrder: async (id) => session.command((e) => e.cancel(id)),
      cancelAllOrders: async () => session.command((e) => {
        for (const order of e.state.orders.filter(listed)) e.cancel(order.id);
      }),
      closePosition: async (positionId, quantity) => session.command((e) => {
        const position = Object.values(e.state.positions).find((p) => p.id === positionId);
        if (!position) throw new CryptoError("POSITION_NOT_FOUND", "Position not found");
        e.close(position.symbol, quantity);
      }),
      closeAllPositions: async () => session.command((e) => {
        for (const symbol of Object.keys(e.state.positions)) e.close(symbol);
      }),
      modifyPosition: async (positionId, levels) => session.command((e) => {
        const position = Object.values(e.state.positions).find((p) => p.id === positionId);
        if (!position) throw new CryptoError("POSITION_NOT_FOUND", "Position not found");
        e.protect(position.symbol, levels);
        return positionOf(position);
      }),
      subscribe(handler) {
        tradingHandlers.add(handler);
        return () => tradingHandlers.delete(handler);
      },
      derivatives: {
        terms,
        configure(symbol, settings) {
          session.command((e) => e.configure(symbol, settings));
          return terms(symbol);
        },
        preview(input) {
          try {
            return engine().preview(toRequest(input));
          } catch {
            return null;
          }
        },
        reset() {
          session.reset();
          accountChanged();
          announce();
        },
      },
    },

    storage: {
      get: (key) => safeStorage.getItem(key),
      set: (key, value) => void safeStorage.setItem(key, value),
      remove: (key) => void safeStorage.removeItem(key),
    },
  };
}
