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
  /** Number of bars required before the first signal can be evaluated. */
  readonly warmupBars: number;
  getSignal(candles: readonly Candle[], completedIndex: number): BacktestSignal;
}
