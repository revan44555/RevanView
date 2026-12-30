/**
 * Binance COIN-M perpetuals (BTCUSD_PERP …): inverse contracts margined in the
 * coin. Charts and prices only; the USDT paper account cannot trade them.
 */
import { StreamSocket } from "./socket.ts";
import { parseStream, toKline, type BinanceOptions, type RawKline } from "./binanceFutures.ts";
import type { CandleQuery, Kline, MarketSource, Subscription } from "./source.ts";
import type { Instrument } from "../core/types.ts";

export const COINM_REST = "https://dapi.binance.com/dapi/v1";
export const COINM_WS = "wss://dstream.binance.com/stream";

const PAGE = 1500;
const MAX_PAGES = 12;
/** The longest window one klines call accepts here. */
const SPAN = 200 * 86_400_000;
/** USD per contract: a hundred for bitcoin, ten for everything else. */
const contractUsd = (symbol: string) => (symbol.startsWith("BTCUSD") ? 100 : 10);

interface CoinmSymbol {
  symbol: string;
  contractStatus: string;
  contractType: string;
  baseAsset: string;
  quoteAsset: string;
  filters: Array<{ filterType: string; tickSize?: string; stepSize?: string; minQty?: string }>;
}

export function parseCoinmInstrument(raw: CoinmSymbol): Instrument | null {
  if (raw.contractStatus !== "TRADING" || raw.contractType !== "PERPETUAL" || !raw.symbol.endsWith("USD_PERP")) return null;
  const priceStep = Number(raw.filters.find((f) => f.filterType === "PRICE_FILTER")?.tickSize);
  if (!(priceStep > 0)) return null;
  return {
    symbol: raw.symbol, kind: "inverse", base: raw.baseAsset, quote: raw.quoteAsset,
    priceStep, qtyStep: 1, minQty: 1, minNotional: contractUsd(raw.symbol), maxLeverage: 1, makerFee: 0.0001, takerFee: 0.0005,
  };
}

export function createBinanceCoinm(options: BinanceOptions = {}): MarketSource {
  const doFetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const get = async <T>(path: string, params: Record<string, string | number> = {}): Promise<T> => {
    const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    const response = await doFetch(`${COINM_REST}/${path}${query ? `?${query}` : ""}`);
    if (!response.ok) throw new Error(`Binance COIN-M ${path} failed: ${response.status}`);
    return (await response.json()) as T;
  };

  let socket: StreamSocket | null = null;
  let subscription: Subscription = { quotes: [], trades: [], candles: [] };
  const apply = () => {
    const lower = (s: string) => s.toLowerCase();
    socket?.set([
      ...subscription.quotes.map((s) => `${lower(s)}@bookTicker`),
      ...subscription.trades.map((s) => `${lower(s)}@aggTrade`),
      ...subscription.candles.map((c) => `${lower(c.symbol)}@kline_${c.timeframe}`),
    ]);
  };

  return {
    async instruments() {
      const info = await get<{ symbols: CoinmSymbol[] }>("exchangeInfo");
      return info.symbols.map(parseCoinmInstrument).filter((i): i is Instrument => i !== null);
    },

    async candles({ symbol, timeframe, limit, from, to }: CandleQuery) {
      const count = Math.min(PAGE, limit ?? 500);
      if (from == null) {
        const params: Record<string, string | number> = { symbol, interval: timeframe, limit: count };
        if (to != null) params.endTime = to - 1;
        return (await get<RawKline[]>("klines", params)).map(toKline);
      }
      // Walk backwards, each window within the venue's span.
      let bars: Kline[] = [];
      let end = (to ?? Date.now() + 1) - 1;
      for (let page = 0; page < MAX_PAGES && end >= from; page += 1) {
        const start = Math.max(from, end - SPAN + 1);
        const rows = (await get<RawKline[]>("klines", { symbol, interval: timeframe, startTime: start, endTime: end, limit: PAGE })).map(toKline);
        if (!rows.length) break;
        bars = [...rows, ...bars];
        // A full page may have stopped short of the window's start.
        end = (rows.length < PAGE ? start : rows[0]!.time) - 1;
      }
      return limit ? bars.slice(-limit) : bars;
    },

    async tickers() {
      const rows = await get<Array<{ symbol: string; lastPrice: string; priceChangePercent: string; volume: string }>>("ticker/24hr");
      return rows.map((r) => ({ symbol: r.symbol, price: Number(r.lastPrice), changePct: Number(r.priceChangePercent), volume: Number(r.volume) * contractUsd(r.symbol) }));
    },

    async quotes(symbols) {
      const wanted = new Set(symbols);
      const rows = await get<Array<{ symbol: string; bidPrice: string; askPrice: string }>>("ticker/bookTicker");
      return rows.filter((r) => wanted.has(r.symbol)).map((r) => ({ symbol: r.symbol, bid: Number(r.bidPrice), ask: Number(r.askPrice) }));
    },

    async fundingHistory() {
      return [];
    },

    async info(symbol) {
      const [premium, interest, day] = await Promise.all([
        get<Array<{ markPrice: string; indexPrice: string; lastFundingRate: string; nextFundingTime: number }>>("premiumIndex", { symbol }),
        get<{ openInterest: string }>("openInterest", { symbol }),
        get<Array<{ highPrice: string; lowPrice: string; volume: string; priceChangePercent: string }>>("ticker/24hr", { symbol }),
      ]);
      const p = premium[0];
      const t = day[0];
      return {
        mark: Number(p?.markPrice), index: Number(p?.indexPrice), fundingRate: Number(p?.lastFundingRate), nextFundingAt: p?.nextFundingTime,
        openInterestUsd: Number(interest.openInterest) * contractUsd(symbol),
        high: Number(t?.highPrice), low: Number(t?.lowPrice), quoteVolume: Number(t?.volume) * contractUsd(symbol), changePct: Number(t?.priceChangePercent),
      };
    },

    connect(onEvent, onState) {
      socket = new StreamSocket({ url: COINM_WS, onMessage: (data) => parseStream(data).forEach(onEvent), onState, impl: options.webSocketImpl });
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
