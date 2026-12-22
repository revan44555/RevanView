import type { Candle } from "../../schemas.ts";
import type { BacktestStrategy } from "./types.ts";

/** Two-candle engulfing price-action rule, independent of chart indicators. */
export const candleEngulfingStrategy: BacktestStrategy = {
  id: "candle-engulfing",
  name: "Candle engulfing",
  warmupBars: 2,
  getSignal(candles: readonly Candle[], completedIndex: number) {
    if (completedIndex < 1 || completedIndex >= candles.length) return null;
    const previous = candles[completedIndex - 1]!;
    const completed = candles[completedIndex]!;
    const bullish = previous.close < previous.open &&
      completed.close > completed.open &&
      completed.open <= previous.close &&
      completed.close >= previous.open;
    if (bullish) return "LONG";
    const bearish = previous.close > previous.open &&
      completed.close < completed.open &&
      completed.open >= previous.close &&
      completed.close <= previous.open;
    return bearish ? "SHORT" : null;
  },
};
