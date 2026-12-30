/**
 * What the crypto side needs from a venue. Implement this to add an exchange or
 * a spot market; nothing above it knows about Binance.
 */
import type { Instrument } from "../core/types.ts";
import type { PriceBar } from "../core/engine.ts";

export interface Kline extends PriceBar {
  /** Epoch ms of the open. */
  time: number;
  volume: number;
}

export interface CandleQuery {
  symbol: string;
  timeframe: string;
  limit?: number;
  from?: number;
  to?: number;
}

export interface Ticker {
  symbol: string;
  price: number;
  changePct: number;
  volume: number;
}

export interface FundingEvent {
  time: number;
  rate: number;
  mark?: number;
}

/** Figures about one symbol; a market leaves out what it does not have. */
export interface MarketInfo {
  mark?: number;
  index?: number;
  fundingRate?: number;
  nextFundingAt?: number;
  openInterestUsd?: number;
  high?: number;
  low?: number;
  quoteVolume?: number;
  changePct?: number;
}

export type StreamEvent =
  | { type: "quote"; symbol: string; bid: number; ask: number }
  | { type: "trade"; symbol: string; price: number; time?: number }
  | { type: "mark"; symbol: string; price: number; fundingRate: number; nextFundingAt: number }
  | { type: "kline"; symbol: string; timeframe: string; bar: Kline; at?: number };

/** The live data currently wanted. */
export interface Subscription {
  quotes: readonly string[];
  trades: readonly string[];
  candles: ReadonlyArray<{ symbol: string; timeframe: string }>;
}

export type SourceState = "connecting" | "connected" | "reconnecting" | "disconnected";

export interface MarketSource {
  instruments(): Promise<Instrument[]>;
  candles(query: CandleQuery): Promise<Kline[]>;
  tickers(): Promise<Ticker[]>;
  quotes(symbols: readonly string[]): Promise<Array<{ symbol: string; bid: number; ask: number }>>;
  fundingHistory(symbol: string, from: number, to: number): Promise<FundingEvent[]>;
  info?(symbol: string): Promise<MarketInfo>;
  connect(onEvent: (event: StreamEvent) => void, onState: (state: SourceState) => void): void;
  want(subscription: Subscription): void;
  disconnect(): void;
}
