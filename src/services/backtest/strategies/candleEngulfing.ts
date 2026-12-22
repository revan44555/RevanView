import type { Candle } from "../../schemas.ts";
import type { BacktestStrategy } from "./types.ts";

/** Two-candle engulfing price-action rule, independent of chart indicators. */
export const candleEngulfingStrategy: BacktestStrategy = {
  id: "candle-engulfing",
  name: "Candle engulfing",
  lookbackBars: 2,
  getSignal(completedHistory: readonly Readonly<Candle>[]) {
    if (completedHistory.length !== 2) return null;
    const previous = completedHistory[0]!;
    const completed = completedHistory[1]!;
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
