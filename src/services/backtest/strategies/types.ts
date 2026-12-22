import type { Candle } from "../../schemas.ts";

export type BacktestSignal = "LONG" | "SHORT" | null;

/**
 * Independent strategy contract. Implementations receive raw, completed OHLCV
 * candles only; chart-indicator modules and indicator outputs are not part of
 * this API.
 */
export interface BacktestStrategy {
  readonly id: string;
  readonly name: string;
  /** Number of completed historical bars supplied for each signal evaluation. */
  readonly lookbackBars: number;
  getSignal(completedHistory: readonly Readonly<Candle>[]): BacktestSignal;
}
