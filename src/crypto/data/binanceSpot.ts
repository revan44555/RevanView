/** Binance spot: the public market-data hosts only, no API key. */
import { StreamSocket } from "./socket.ts";
import { parseStream, toKline, type BinanceOptions, type RawKline } from "./binanceFutures.ts";
import type { CandleQuery, Kline, MarketSource, StreamEvent, Subscription } from "./source.ts";
import type { Instrument } from "../core/types.ts";
import { SPOT_SUFFIX } from "../markets.ts";

export const SPOT_REST = "https://data-api.binance.vision/api/v3";
export const SPOT_WS = "wss://data-stream.binance.vision/stream";

const FEE = 0.001;
const PAGE = 1000;
const MAX_PAGES = 12;

interface SpotSymbol {
  symbol: string;
  status: string;
  baseAsset: string;
  quoteAsset: string;
  filters: Array<{ filterType: string; tickSize?: string; stepSize?: string; minQty?: string; minNotional?: string }>;
}

const venue = (symbol: string) => symbol.slice(0, -SPOT_SUFFIX.length);
const named = (symbol: string) => `${symbol}${SPOT_SUFFIX}`;

export function parseSpotInstrument(raw: SpotSymbol): Instrument | null {
  if (raw.status !== "TRADING" || raw.quoteAsset !== "USDT") return null;
  const filter = (type: string) => raw.filters.find((f) => f.filterType === type);
  const priceStep = Number(filter("PRICE_FILTER")?.tickSize);
  const lot = filter("LOT_SIZE");
  const qtyStep = Number(lot?.stepSize);
  if (!(priceStep > 0) || !(qtyStep > 0)) return null;
  return {
    symbol: named(raw.symbol),
    kind: "spot",
    base: raw.baseAsset,
    quote: raw.quoteAsset,
    priceStep,
    qtyStep,
    minQty: Number(lot?.minQty) || qtyStep,
    minNotional: Number((filter("NOTIONAL") ?? filter("MIN_NOTIONAL"))?.minNotional) || 5,
    maxLeverage: 1,
    makerFee: FEE,
    takerFee: FEE,
  };
}

/** Spot book tickers carry no event name; give them one and rename the pair. */
export function parseSpotStream(data: unknown): StreamEvent[] {
  const d = data as Record<string, unknown> | null;
  if (!d || typeof d.s !== "string") return [];
  const event = d.e === undefined && d.u !== undefined && d.b !== undefined ? { ...d, e: "bookTicker" } : d;
  return parseStream(event).map((e) => ({ ...e, symbol: named(e.symbol) }));
}

export function createBinanceSpot(options: BinanceOptions = {}): MarketSource {
  const doFetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const get = async <T>(path: string, params: Record<string, string | number> = {}): Promise<T> => {
    const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    const response = await doFetch(`${SPOT_REST}/${path}${query ? `?${query}` : ""}`);
    if (!response.ok) throw new Error(`Binance spot ${path} failed: ${response.status}`);
    return (await response.json()) as T;
  };

  let socket: StreamSocket | null = null;
  let subscription: Subscription = { quotes: [], trades: [], candles: [] };
  const apply = () => {
    const stream = (s: string) => venue(s).toLowerCase();
    socket?.set([
      ...subscription.quotes.map((s) => `${stream(s)}@bookTicker`),
      ...subscription.trades.map((s) => `${stream(s)}@aggTrade`),
      ...subscription.candles.map((c) => `${stream(c.symbol)}@kline_${c.timeframe}`),
    ]);
  };

  return {
    async instruments() {
      const info = await get<{ symbols: SpotSymbol[] }>("exchangeInfo", { permissions: "SPOT", showPermissionSets: "false" });
      return info.symbols.map(parseSpotInstrument).filter((i): i is Instrument => i !== null);
    },

    async candles({ symbol, timeframe, limit, from, to }: CandleQuery) {
      const base = { symbol: venue(symbol), interval: timeframe };
      const end = to == null ? undefined : to - 1;
      if (from == null) {
        const params: Record<string, string | number> = { ...base, limit: Math.min(PAGE, limit ?? 500) };
        if (end != null) params.endTime = end;
        return (await get<RawKline[]>("klines", params)).map(toKline);
      }
      const bars: Kline[] = [];
      let start = from;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const params: Record<string, string | number> = { ...base, startTime: start, limit: PAGE };
        if (end != null) params.endTime = end;
        const rows = (await get<RawKline[]>("klines", params)).map(toKline);
        bars.push(...rows);
        if (rows.length < PAGE) break;
        start = rows[rows.length - 1]!.time + 1;
      }
      return limit ? bars.slice(-limit) : bars;
    },

    async tickers() {
      const rows = await get<Array<{ symbol: string; lastPrice: string; priceChangePercent: string; quoteVolume: string }>>("ticker/24hr");
      return rows.map((r) => ({ symbol: named(r.symbol), price: Number(r.lastPrice), changePct: Number(r.priceChangePercent), volume: Number(r.quoteVolume) }));
    },

    async quotes(symbols) {
      const rows = await get<Array<{ symbol: string; bidPrice: string; askPrice: string }>>("ticker/bookTicker", { symbols: JSON.stringify(symbols.map(venue)) });
      return rows.map((r) => ({ symbol: named(r.symbol), bid: Number(r.bidPrice), ask: Number(r.askPrice) }));
    },

    async fundingHistory() {
      return [];
    },

    async info(symbol) {
      const t = await get<{ highPrice: string; lowPrice: string; quoteVolume: string; priceChangePercent: string }>("ticker/24hr", { symbol: venue(symbol) });
      return { high: Number(t.highPrice), low: Number(t.lowPrice), quoteVolume: Number(t.quoteVolume), changePct: Number(t.priceChangePercent) };
    },

    connect(onEvent, onState) {
      socket = new StreamSocket({ url: SPOT_WS, onMessage: (data) => parseSpotStream(data).forEach(onEvent), onState, impl: options.webSocketImpl });
      apply();
    },

    want(next) {
      subscription = next;
      apply();
    },

    disconnect() {
      socket?.stop();
      socket = null;
    },
  };
}
