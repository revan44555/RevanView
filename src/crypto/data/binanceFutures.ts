/** Binance USDⓈ-M perpetual futures: public data only, no API key. */
import { StreamSocket } from "./socket.ts";
import type { CandleQuery, Kline, MarketSource, SourceState, StreamEvent, Subscription } from "./source.ts";
import type { Instrument } from "../core/types.ts";

export const FUTURES_REST = "https://fapi.binance.com/fapi/v1";
/** Book tickers and market streams are served from different routes. */
export const FUTURES_PUBLIC_WS = "wss://fstream.binance.com/public/stream";
export const FUTURES_MARKET_WS = "wss://fstream.binance.com/market/stream";

const MAKER_FEE = 0.0002;
const TAKER_FEE = 0.0005;
const PAGE = 1500;
/** Bound on one request chain, so a wide range cannot hammer the API. */
const MAX_PAGES = 8;

interface ExchangeSymbol {
  symbol: string;
  status: string;
  contractType: string;
  baseAsset: string;
  quoteAsset: string;
  filters: Array<{ filterType: string; tickSize?: string; stepSize?: string; minQty?: string; notional?: string }>;
}

export function parseInstrument(raw: ExchangeSymbol): Instrument | null {
  if (raw.status !== "TRADING" || raw.contractType !== "PERPETUAL" || raw.quoteAsset !== "USDT") return null;
  const filter = (type: string) => raw.filters.find((f) => f.filterType === type);
  const priceStep = Number(filter("PRICE_FILTER")?.tickSize);
  const lot = filter("LOT_SIZE");
  const qtyStep = Number(lot?.stepSize);
  if (!(priceStep > 0) || !(qtyStep > 0)) return null;
  return {
    symbol: raw.symbol,
    kind: "perpetual",
    base: raw.baseAsset,
    quote: raw.quoteAsset,
    priceStep,
    qtyStep,
    minQty: Number(lot?.minQty) || qtyStep,
    minNotional: Number(filter("MIN_NOTIONAL")?.notional) || 5,
    maxLeverage: /^(BTC|ETH)$/.test(raw.baseAsset) ? 125 : 75,
    makerFee: MAKER_FEE,
    takerFee: TAKER_FEE,
  };
}

export type RawKline = [number, string, string, string, string, string, ...unknown[]];

export const toKline = (r: RawKline): Kline => ({
  time: r[0], open: Number(r[1]), high: Number(r[2]), low: Number(r[3]), close: Number(r[4]), volume: Number(r[5]),
});

/** Turn a stream payload into events. Exported for tests. */
export function parseStream(data: unknown): StreamEvent[] {
  if (Array.isArray(data)) return data.flatMap(parseStream);
  const d = data as Record<string, unknown> | null;
  if (!d || typeof d.s !== "string") return [];
  const symbol = d.s;
  if (d.e === "bookTicker") return [{ type: "quote", symbol, bid: Number(d.b), ask: Number(d.a) }];
  if (d.e === "aggTrade") return [{ type: "trade", symbol, price: Number(d.p), time: Number(d.T) }];
  if (d.e === "markPriceUpdate") return [{ type: "mark", symbol, price: Number(d.p), fundingRate: Number(d.r), nextFundingAt: Number(d.T) }];
  if (d.e === "kline") {
    const k = d.k as Record<string, unknown>;
    const bar = { time: Number(k.t), open: Number(k.o), high: Number(k.h), low: Number(k.l), close: Number(k.c), volume: Number(k.v) };
    return [{ type: "kline", symbol, timeframe: String(k.i), bar, at: Number(d.E) }];
  }
  return [];
}

export type BinanceOptions = BinanceFuturesOptions;

export interface BinanceFuturesOptions {
  fetchImpl?: typeof fetch;
  webSocketImpl?: typeof WebSocket;
}

export function createBinanceFutures(options: BinanceFuturesOptions = {}): MarketSource {
  const doFetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const get = async <T>(path: string, params: Record<string, string | number> = {}): Promise<T> => {
    const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    const response = await doFetch(`${FUTURES_REST}/${path}${query ? `?${query}` : ""}`);
    if (!response.ok) throw new Error(`Binance ${path} failed: ${response.status}`);
    return (await response.json()) as T;
  };

  let quoteSocket: StreamSocket | null = null;
  let marketSocket: StreamSocket | null = null;
  let subscription: Subscription = { quotes: [], trades: [], candles: [] };

  const apply = () => {
    const lower = (s: string) => s.toLowerCase();
    quoteSocket?.set(subscription.quotes.map((s) => `${lower(s)}@bookTicker`));
    marketSocket?.set([
      "!markPrice@arr@1s",
      ...subscription.trades.map((s) => `${lower(s)}@aggTrade`),
      ...subscription.candles.map((c) => `${lower(c.symbol)}@kline_${c.timeframe}`),
    ]);
  };

  return {
    async instruments() {
      const info = await get<{ symbols: ExchangeSymbol[] }>("exchangeInfo");
      return info.symbols.map(parseInstrument).filter((i): i is Instrument => i !== null);
    },

    async candles({ symbol, timeframe, limit, from, to }: CandleQuery) {
      // `to` is exclusive here and inclusive at Binance.
      const end = to == null ? undefined : to - 1;
      if (from == null) {
        const params: Record<string, string | number> = { symbol, interval: timeframe, limit: Math.min(PAGE, limit ?? 500) };
        if (end != null) params.endTime = end;
        return (await get<RawKline[]>("klines", params)).map(toKline);
      }
      const bars: Kline[] = [];
      let start = from;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const params: Record<string, string | number> = { symbol, interval: timeframe, startTime: start, limit: PAGE };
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
      return rows.map((r) => ({ symbol: r.symbol, price: Number(r.lastPrice), changePct: Number(r.priceChangePercent), volume: Number(r.quoteVolume) }));
    },

    async quotes(symbols) {
      const wanted = new Set(symbols);
      const rows = await get<Array<{ symbol: string; bidPrice: string; askPrice: string }>>("ticker/bookTicker");
      return rows.filter((r) => wanted.has(r.symbol)).map((r) => ({ symbol: r.symbol, bid: Number(r.bidPrice), ask: Number(r.askPrice) }));
    },

    async fundingHistory(symbol, from, to) {
      const rows = await get<Array<{ fundingTime: number; fundingRate: string; markPrice?: string }>>("fundingRate", { symbol, startTime: from, endTime: to, limit: 100 });
      return rows.map((r) => ({ time: r.fundingTime, rate: Number(r.fundingRate), mark: Number(r.markPrice) || undefined }));
    },

    async info(symbol) {
      const [premium, interest, day] = await Promise.all([
        get<{ markPrice: string; indexPrice: string; lastFundingRate: string; nextFundingTime: number }>("premiumIndex", { symbol }),
        get<{ openInterest: string }>("openInterest", { symbol }),
        get<{ highPrice: string; lowPrice: string; quoteVolume: string; priceChangePercent: string }>("ticker/24hr", { symbol }),
      ]);
      return {
        mark: Number(premium.markPrice), index: Number(premium.indexPrice),
        fundingRate: Number(premium.lastFundingRate), nextFundingAt: premium.nextFundingTime,
        openInterestUsd: Number(interest.openInterest) * Number(premium.markPrice),
        high: Number(day.highPrice), low: Number(day.lowPrice), quoteVolume: Number(day.quoteVolume), changePct: Number(day.priceChangePercent),
      };
    },

    connect(onEvent, onState) {
      const states: Record<"quote" | "market", SourceState> = { quote: "connecting", market: "connecting" };
      // Connected only when both routes are.
      const report = (key: keyof typeof states) => (state: SourceState) => {
        states[key] = state;
        const all = Object.values(states);
        onState(all.every((s) => s === "connected") ? "connected" : all.includes("reconnecting") ? "reconnecting" : "connecting");
      };
      const onMessage = (data: unknown) => parseStream(data).forEach(onEvent);
      quoteSocket = new StreamSocket({ url: FUTURES_PUBLIC_WS, onMessage, onState: report("quote"), impl: options.webSocketImpl });
      marketSocket = new StreamSocket({ url: FUTURES_MARKET_WS, onMessage, onState: report("market"), impl: options.webSocketImpl });
      apply();
    },

    want(next) {
      subscription = next;
      apply();
    },

    disconnect() {
      quoteSocket?.stop();
      marketSocket?.stop();
      quoteSocket = marketSocket = null;
    },
  };
}
