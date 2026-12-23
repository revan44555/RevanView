import type {
  CandleRequest,
  CatalogEntry,
  ConnectionState,
  MarketDataSource,
  MarketEvent,
  OpenChartsAdapter,
  Quote,
  Unsubscribe,
} from "../../src/adapter/types.ts";
import type { Candle, Symbol } from "../../src/services/schemas.ts";
import { safeStorage } from "../../src/lib/safe-storage.ts";

/**
 * A live market-data adapter for Binance's public API.
 *
 * This exists to show that the OpenCharts adapter contract is implementable
 * against a real backend, in one file, with no changes to the terminal. It
 * needs no API key: klines and book tickers are public endpoints.
 *
 * Market data is live. Trading is whatever you compose with it — see
 * `createBinancePaperAdapter()` below, which pairs this feed with the bundled
 * paper-trading engine so you can trade live prices without risking anything.
 *
 * Caveats worth knowing before you ship this:
 *   - Binance restricts access from some jurisdictions, and rate-limits by IP.
 *   - Ticks are best bid/ask (`@bookTicker`), not trades.
 *   - A default list is below; any other USDT pair can be added at run time
 *     through `catalog`, with its tick size read from `/api/v3/exchangeInfo`.
 */

const REST_BASE = "https://api.binance.com/api/v3";
const WS_BASE = "wss://stream.binance.com:9443/stream";

interface PairSpec { pair: string; label: string; tickSize: number; futures?: boolean }

/** The pairs every visitor starts with: base asset, name, price step. */
const DEFAULT_PAIRS: Array<[string, string, number]> = [
  ["BTC", "Bitcoin", 0.01],
  ["ETH", "Ethereum", 0.01],
  ["SOL", "Solana", 0.01],
  ["BNB", "BNB", 0.01],
  ["XRP", "XRP", 0.0001],
  ["ADA", "Cardano", 0.0001],
  ["DOGE", "Dogecoin", 0.00001],
  ["TRX", "TRON", 0.0001],
  ["TON", "Toncoin", 0.001],
  ["AVAX", "Avalanche", 0.01],
  ["LINK", "Chainlink", 0.01],
  ["DOT", "Polkadot", 0.001],
  ["LTC", "Litecoin", 0.01],
  ["BCH", "Bitcoin Cash", 0.1],
  ["SUI", "Sui", 0.0001],
  ["NEAR", "NEAR", 0.001],
  ["APT", "Aptos", 0.001],
  ["ARB", "Arbitrum", 0.0001],
  ["OP", "Optimism", 0.0001],
  ["ATOM", "Cosmos", 0.001],
  ["UNI", "Uniswap", 0.001],
  ["AAVE", "Aave", 0.01],
  ["INJ", "Injective", 0.001],
  ["FIL", "Filecoin", 0.001],
  ["ETC", "Ethereum Classic", 0.01],
  ["ICP", "Internet Computer", 0.001],
  ["HBAR", "Hedera", 0.00001],
  ["XLM", "Stellar", 0.0001],
  ["SHIB", "Shiba Inu", 0.00000001],
  ["PEPE", "Pepe", 0.00000001],
];

/** Symbol → Binance pair. Pairs added from the catalog join this map. */
const SYMBOL_MAP: Record<string, PairSpec> = {
  ...Object.fromEntries(DEFAULT_PAIRS.map(([base, label, tickSize]) => [`${base}USDT`, { pair: `${base}USDT`, label, tickSize }])),
  // Binance's BTC dominance index: a futures product, so it comes from the futures API.
  BTCDOMUSDT: { pair: "BTCDOMUSDT", label: "BTC Dominans", tickSize: 0.1, futures: true },
};

const CUSTOM_KEY = "rv-custom-pairs";
const PAIR_NAME = /^[A-Z0-9]{2,20}USDT$/;
type CustomPair = { name: string; label: string; tickSize: number };

function readCustomPairs(): CustomPair[] {
  try {
    const saved: unknown = JSON.parse(safeStorage.getItem(CUSTOM_KEY) ?? "[]");
    return Array.isArray(saved)
      ? (saved as CustomPair[]).filter((p) => PAIR_NAME.test(p?.name ?? "") && p.tickSize > 0)
      : [];
  } catch {
    return [];
  }
}

const FUTURES_BASE = "https://fapi.binance.com/fapi/v1";
const restBase = (symbol: string) => (SYMBOL_MAP[symbol]?.futures ? FUTURES_BASE : REST_BASE);
/** Book tickers arrive hundreds of times a second; the screen needs a few. */
const TICK_MS = 300;

const PAIR_TO_SYMBOL = new Map(
  Object.entries(SYMBOL_MAP).map(([symbol, { pair }]) => [pair, symbol]),
);

function register({ name, label, tickSize }: CustomPair): void {
  if (SYMBOL_MAP[name]) return;
  SYMBOL_MAP[name] = { pair: name, label, tickSize };
  PAIR_TO_SYMBOL.set(name, name);
}

/** OpenCharts timeframes happen to match Binance's interval strings. */
const INTERVALS = new Set(["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"]);

// ── Pure helpers (exported for tests) ─────────────────────

export function toBinancePair(symbol: string): string | null {
  return SYMBOL_MAP[symbol]?.pair ?? null;
}

export function fromBinancePair(pair: string): string | null {
  return PAIR_TO_SYMBOL.get(pair.toUpperCase()) ?? null;
}

export type BinanceKline = [
  openTime: number,
  open: string,
  high: string,
  low: string,
  close: string,
  volume: string,
  ...rest: unknown[],
];

/**
 * Binance sends prices as strings and times in milliseconds; OpenCharts wants
 * numbers and seconds.
 */
export function klineToCandle(kline: BinanceKline): Candle {
  return {
    time: Math.floor(kline[0] / 1000),
    open: Number(kline[1]),
    high: Number(kline[2]),
    low: Number(kline[3]),
    close: Number(kline[4]),
    volume: Number(kline[5]),
  };
}

export function buildKlineUrl(request: CandleRequest): string | null {
  const pair = toBinancePair(request.symbol);
  if (!pair || !INTERVALS.has(request.timeframe)) return null;

  const params = new URLSearchParams({ symbol: pair, interval: request.timeframe });
  // Binance caps at 1000 bars per call.
  params.set("limit", String(Math.min(1000, Math.max(1, Math.floor(request.limit ?? 500)))));
  if (request.fromMs != null) params.set("startTime", String(Math.floor(request.fromMs)));
  // `toMs` is exclusive in the OpenCharts contract but Binance's `endTime` is
  // inclusive, so the boundary bar would come back twice while the chart pages
  // backwards. Step back a millisecond.
  if (request.toMs != null) params.set("endTime", String(Math.floor(request.toMs) - 1));
  return `${restBase(request.symbol)}/klines?${params.toString()}`;
}

export function buildStreamUrl(symbols: readonly string[]): string {
  const streams = symbols
    .filter((s) => !SYMBOL_MAP[s]?.futures)
    .map((s) => toBinancePair(s))
    .filter((pair): pair is string => pair !== null)
    .map((pair) => `${pair.toLowerCase()}@bookTicker`)
    .join("/");
  return `${WS_BASE}?streams=${streams}`;
}

function symbolSpec(name: string, tickSize: number, label: string): Symbol {
  return {
    id: name,
    name,
    displayName: label,
    category: "CRYPTO",
    contractSize: 1,
    tickSize,
    tickValue: tickSize,
    marginPercent: 1,
    maxLeverage: 100,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  } as Symbol;
}

export interface BinanceOptions {
  /** Restrict to a subset of the symbols above. */
  symbols?: string[];
  /** Injected in tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Injected in tests; defaults to the global WebSocket. */
  webSocketImpl?: typeof WebSocket;
}

export function createBinanceMarketData(options: BinanceOptions = {}): MarketDataSource {
  for (const pair of readCustomPairs()) register(pair);
  const names = options.symbols?.filter((s) => s in SYMBOL_MAP) ?? Object.keys(SYMBOL_MAP);
  let streamed = new Set<string>();
  let requestId = 0;
  const subscribePairs = (target: WebSocket, symbols: string[]) => {
    const params = symbols.filter((s) => !SYMBOL_MAP[s]?.futures).map((s) => `${SYMBOL_MAP[s]!.pair.toLowerCase()}@bookTicker`);
    if (params.length === 0) return;
    target.send(JSON.stringify({ method: "SUBSCRIBE", params, id: ++requestId }));
    for (const symbol of symbols) streamed.add(symbol);
  };
  const doFetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const SocketImpl = options.webSocketImpl ?? globalThis.WebSocket;

  const handlers = new Set<(event: MarketEvent) => void>();
  const stateListeners = new Set<(state: ConnectionState) => void>();
  let socket: WebSocket | null = null;
  let state: ConnectionState = "disconnected";
  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let closedByUs = false;
  // Each socket owns a generation. Late events from a socket closed during a
  // reconnect must never mutate the state of its replacement.
  let connectionGeneration = 0;

  // Futures symbols are not on the spot stream; poll their quote instead.
  const polled = names.filter((n) => SYMBOL_MAP[n]?.futures);
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  const poll = async () => {
    for (const symbol of polled) {
      try {
        const response = await doFetch(`${FUTURES_BASE}/ticker/bookTicker?symbol=${SYMBOL_MAP[symbol]!.pair}`);
        if (!response.ok) continue;
        const data = (await response.json()) as { bidPrice?: string; askPrice?: string };
        if (data.bidPrice == null || data.askPrice == null || closedByUs) continue;
        emit({ type: "tick", symbol, bid: Number(data.bidPrice), ask: Number(data.askPrice), timestamp: Date.now() });
      } catch {
        // The next poll tries again.
      }
    }
  };

  // At most one tick per symbol per TICK_MS, always ending on the newest quote.
  const lastSent = new Map<string, number>();
  const waiting = new Map<string, MarketEvent & { type: "tick" }>();
  const throttled = (event: MarketEvent & { type: "tick" }) => {
    const since = Date.now() - (lastSent.get(event.symbol) ?? 0);
    if (since >= TICK_MS && !waiting.has(event.symbol)) {
      lastSent.set(event.symbol, Date.now());
      emit(event);
      return;
    }
    if (!waiting.has(event.symbol)) {
      setTimeout(() => {
        const latest = waiting.get(event.symbol);
        waiting.delete(event.symbol);
        if (!latest || closedByUs) return;
        lastSent.set(latest.symbol, Date.now());
        emit(latest);
      }, TICK_MS - since);
    }
    waiting.set(event.symbol, event);
  };

  const setState = (next: ConnectionState) => {
    if (state === next) return;
    state = next;
    for (const listener of [...stateListeners]) {
      try {
        listener(next);
      } catch (err) {
        console.error("[binance] connection listener threw", err);
      }
    }
  };

  const emit = (event: MarketEvent) => {
    for (const handler of [...handlers]) {
      try {
        handler(event);
      } catch (err) {
        console.error("[binance] subscriber threw", err);
      }
    }
  };

  // The stream only speaks when a quote moves, so quiet pairs would show "--".
  // One request fills the whole list; newer stream ticks win.
  const snapshot = async () => {
    const pairs = names.filter((n) => !SYMBOL_MAP[n]?.futures).map(toBinancePair).filter((p): p is string => p !== null);
    if (pairs.length === 0) return;
    try {
      const response = await doFetch(`${REST_BASE}/ticker/bookTicker?symbols=${encodeURIComponent(JSON.stringify(pairs))}`);
      if (!response.ok) return;
      const rows = (await response.json()) as Array<{ symbol: string; bidPrice: string; askPrice: string }>;
      if (!Array.isArray(rows) || closedByUs) return;
      for (const row of rows) {
        const symbol = fromBinancePair(row.symbol);
        if (symbol && !lastSent.has(symbol)) emit({ type: "tick", symbol, bid: Number(row.bidPrice), ask: Number(row.askPrice), timestamp: Date.now() });
      }
    } catch {
      // The stream fills the list instead.
    }
  };

  const open = () => {
    if (socket || names.length === 0) return;
    closedByUs = false;
    const generation = ++connectionGeneration;
    setState(reconnectAttempt === 0 ? "connecting" : "reconnecting");

    const currentSocket = new SocketImpl(buildStreamUrl(names));
    socket = currentSocket;
    streamed = new Set(names);

    currentSocket.onopen = () => {
      if (generation !== connectionGeneration || socket !== currentSocket) return;
      reconnectAttempt = 0;
      setState("connected");
      // Pairs added while the socket was still opening.
      subscribePairs(currentSocket, names.filter((n) => !streamed.has(n)));
    };

    currentSocket.onmessage = (message: MessageEvent) => {
      if (generation !== connectionGeneration || socket !== currentSocket) return;
      try {
        const payload = JSON.parse(String(message.data)) as {
          data?: { s?: string; b?: string; a?: string };
        };
        const data = payload.data;
        if (!data?.s || data.b == null || data.a == null) return;
        const symbol = fromBinancePair(data.s);
        if (!symbol) return;
        throttled({
          type: "tick",
          symbol,
          bid: Number(data.b),
          ask: Number(data.a),
          timestamp: Date.now(),
        });
      } catch {
        // A malformed frame is not worth tearing the stream down for.
      }
    };

    currentSocket.onclose = () => {
      if (generation !== connectionGeneration || socket !== currentSocket) return;
      socket = null;
      if (closedByUs) {
        setState("disconnected");
        return;
      }
      // Exponential backoff, capped — Binance drops idle sockets every 24h and
      // rate-limits reconnect storms.
      setState("reconnecting");
      const delay = Math.min(30_000, 1_000 * 2 ** reconnectAttempt);
      reconnectAttempt += 1;
      reconnectTimer = setTimeout(() => {
        if (generation === connectionGeneration && !closedByUs) open();
      }, delay);
    };

    currentSocket.onerror = () => {
      if (generation !== connectionGeneration || socket !== currentSocket) return;
      // `onclose` always follows, which is where reconnection is handled.
    };
  };

  const listCatalog = async (): Promise<CatalogEntry[]> => {
    const response = await doFetch(`${REST_BASE}/ticker/24hr?type=MINI`);
    if (!response.ok) throw new Error(`Binance ticker failed: ${response.status}`);
    const rows = (await response.json()) as Array<{ symbol: string; openPrice: string; lastPrice: string; quoteVolume: string; count: number }>;
    return rows
      // Delisted pairs stay in the response with no trades.
      .filter((r) => PAIR_NAME.test(r.symbol) && r.count > 0 && Number(r.lastPrice) > 0)
      .map((r) => ({
        name: r.symbol,
        price: Number(r.lastPrice),
        changePct: Number(r.openPrice) > 0 ? (Number(r.lastPrice) / Number(r.openPrice) - 1) * 100 : undefined,
        volume: Number(r.quoteVolume),
      }))
      .sort((a, b) => b.volume - a.volume);
  };

  const addPair = async (name: string): Promise<void> => {
    if (names.includes(name)) return;
    if (!SYMBOL_MAP[name]) {
      if (!PAIR_NAME.test(name)) throw new Error(`Not a USDT pair: ${name}`);
      const response = await doFetch(`${REST_BASE}/exchangeInfo?symbol=${name}`);
      if (!response.ok) throw new Error(`Binance exchangeInfo failed: ${response.status}`);
      const info = (await response.json()) as { symbols?: Array<{ filters?: Array<{ filterType: string; tickSize?: string }> }> };
      const tickSize = Number(info.symbols?.[0]?.filters?.find((f) => f.filterType === "PRICE_FILTER")?.tickSize);
      if (!(tickSize > 0)) throw new Error(`No price step for ${name}`);
      const custom = { name, label: name.slice(0, -4), tickSize };
      register(custom);
      safeStorage.setItem(CUSTOM_KEY, JSON.stringify([...readCustomPairs().filter((p) => p.name !== name), custom]));
    }
    if (!names.includes(name)) names.push(name);
    if (socket?.readyState === 1) subscribePairs(socket, [name]);
    lastSent.delete(name);
    if (socket) void snapshot();
  };

  return {
    catalog: { list: listCatalog, add: addPair },

    getSymbols: () =>
      Promise.resolve(
        names.map((name) => {
          const spec = SYMBOL_MAP[name]!;
          return symbolSpec(name, spec.tickSize, spec.label);
        }),
      ),

    getCandles: async (request: CandleRequest): Promise<Candle[]> => {
      const url = buildKlineUrl(request);
      if (!url) return [];
      const response = await doFetch(url);
      if (!response.ok) {
        throw new Error(`Binance klines failed: ${response.status} ${response.statusText}`);
      }
      const rows = (await response.json()) as BinanceKline[];
      if (!Array.isArray(rows)) return [];
      return rows.map(klineToCandle).filter((c) => Number.isFinite(c.close));
    },

    getQuote: async (symbol: string): Promise<Quote | null> => {
      const pair = toBinancePair(symbol);
      if (!pair) return null;
      const response = await doFetch(`${restBase(symbol)}/ticker/bookTicker?symbol=${pair}`);
      if (!response.ok) return null;
      const data = (await response.json()) as { bidPrice?: string; askPrice?: string };
      if (data.bidPrice == null || data.askPrice == null) return null;
      return {
        symbol,
        bid: Number(data.bidPrice),
        ask: Number(data.askPrice),
        timestamp: Date.now(),
      };
    },

    subscribe: (handler: (event: MarketEvent) => void): Unsubscribe => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },

    connect: () => {
      const fresh = !socket;
      open();
      if (fresh) void snapshot();
      if (polled.length > 0 && !pollTimer) {
        void poll();
        pollTimer = setInterval(() => void poll(), 3000);
      }
    },

    disconnect: () => {
      closedByUs = true;
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
      // Invalidate callbacks before close(): the close event is asynchronous.
      connectionGeneration += 1;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      const closingSocket = socket;
      socket = null;
      closingSocket?.close();
      setState("disconnected");
    },

    getConnectionState: () => state,

    onConnectionChange: (listener) => {
      stateListeners.add(listener);
      listener(state);
      return () => {
        stateListeners.delete(listener);
      };
    },
  };
}

/**
 * Live Binance prices with the bundled paper-trading engine behind them.
 *
 * The engine needs to be told the price to mark positions and trigger resting
 * orders, so each incoming tick is forwarded to it — which is exactly the
 * composition you would write when pairing a real feed with your own
 * execution.
 */
export async function createBinancePaperAdapter(
  options: BinanceOptions = {},
): Promise<OpenChartsAdapter> {
  const [{ createDemoAdapter }, engine] = await Promise.all([
    import("../../src/adapter/demo.ts"),
    import("../../src/services/demo/engine.ts"),
  ]);

  const marketData = createBinanceMarketData(options);
  const paper = createDemoAdapter();

  marketData.subscribe((event) => {
    if (event.type !== "tick") return;
    engine.mark(event.symbol, (event.bid + event.ask) / 2);
  });

  // The paper engine only fills symbols it knows the specification of.
  const { registerDemoSymbols } = await import("../../src/services/demo/instruments.ts");
  registerDemoSymbols(await marketData.getSymbols());
  const catalog = marketData.catalog!;
  marketData.catalog = {
    list: catalog.list,
    add: async (name) => {
      await catalog.add(name);
      registerDemoSymbols(await marketData.getSymbols());
    },
  };

  return {
    name: "binance-paper",
    marketData,
    trading: paper.trading,
    storage: paper.storage,
  };
}
