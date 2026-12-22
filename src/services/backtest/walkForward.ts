import type { Candle } from "../schemas.ts";
import { runBacktest } from "./engine.ts";
import type { BacktestConfig, BacktestResult, BacktestStrategy } from "./engine.ts";

export type WalkForwardConfig = {
  /** Number of prior candles retained as the rolling historical window. */
  trainBars: number;
  /** Maximum number of candles evaluated in each out-of-sample fold. */
  testBars: number;
  /** Distance between consecutive test-window starts; defaults to testBars. */
  stepBars?: number;
};

export type WalkForwardFold = {
  index: number;
  trainStartTime: number;
  trainEndTime: number;
  testStartTime: number;
  testEndTime: number;
  result: BacktestResult;
};

export type WalkForwardResult = {
  strategy: { id: string; name: string };
  config: WalkForwardConfig;
  folds: WalkForwardFold[];
  outOfSample: {
    foldCount: number;
    totalTrades: number;
    winningTrades: number;
    losingTrades: number;
    winRate: number;
    grossProfit: number;
    grossLoss: number;
    totalFees: number;
    netProfit: number;
    averageTradeNetPnl: number;
    netProfitFactor: number;
    averageFoldReturnPct: number;
    worstFoldDrawdown: number;
  };
};

/**
 * Evaluates a fixed strategy on sequential unseen test windows.
 * Each fold receives only its preceding rolling trainBars as warm-up history;
 * execution is disabled until the first out-of-sample candle.
 *
 * This is an out-of-sample evaluation runner, not a parameter fitter or
 * optimizer. The supplied strategy is unchanged across folds.
 */
export function runWalkForward(
  candles: Candle[],
  backtestConfig: BacktestConfig,
  walkForwardConfig: WalkForwardConfig,
  strategy: BacktestStrategy,
): WalkForwardResult {
  const { trainBars, testBars } = walkForwardConfig;
  const stepBars = walkForwardConfig.stepBars ?? testBars;
  if (!Number.isInteger(trainBars) || trainBars < strategy.lookbackBars) {
    throw new Error("trainBars must be an integer at least as large as strategy lookbackBars.");
  }
  if (!Number.isInteger(testBars) || testBars < 1) {
    throw new Error("testBars must be a positive integer.");
  }
  if (!Number.isInteger(stepBars) || stepBars < testBars) {
    throw new Error("stepBars must be an integer greater than or equal to testBars to prevent overlapping out-of-sample periods.");
  }
  if (candles.length <= trainBars) {
    throw new Error("Not enough candles for the requested training and out-of-sample windows.");
  }
  const expectedFolds = Math.ceil((candles.length - trainBars) / stepBars);
  if (expectedFolds > 1_000) {
    throw new Error("Walk-forward evaluation is limited to 1,000 folds; increase testBars or stepBars.");
  }

  const folds: WalkForwardFold[] = [];
  for (let testStart = trainBars; testStart < candles.length; testStart += stepBars) {
    const testEnd = Math.min(testStart + testBars, candles.length);
    const trainStart = Math.max(0, testStart - trainBars);
    const windowCandles = candles.slice(trainStart, testEnd);
    const executionStart = testStart - trainStart;
    const result = runBacktest(
      windowCandles,
      { ...backtestConfig, startIndex: executionStart },
      strategy,
    );
    folds.push({
      index: folds.length + 1,
      trainStartTime: candles[trainStart]!.time,
      trainEndTime: candles[testStart - 1]!.time,
      testStartTime: candles[testStart]!.time,
      testEndTime: candles[testEnd - 1]!.time,
      result,
    });
  }

  const trades = folds.flatMap((fold) => fold.result.trades);
  const winningTrades = trades.filter((trade) => trade.netPnl > 0).length;
  const losingTrades = trades.filter((trade) => trade.netPnl < 0).length;
  const grossProfit = trades.reduce((sum, trade) => sum + Math.max(0, trade.grossPnl), 0);
  const grossLoss = trades.reduce((sum, trade) => sum + Math.max(0, -trade.grossPnl), 0);
  const netWinningPnl = trades.reduce((sum, trade) => sum + Math.max(0, trade.netPnl), 0);
  const netLosingPnl = trades.reduce((sum, trade) => sum + Math.max(0, -trade.netPnl), 0);
  const netProfit = trades.reduce((sum, trade) => sum + trade.netPnl, 0);

  return {
    strategy: { id: strategy.id, name: strategy.name },
    config: { trainBars, testBars, stepBars },
    folds,
    outOfSample: {
      foldCount: folds.length,
      totalTrades: trades.length,
      winningTrades,
      losingTrades,
      winRate: trades.length ? winningTrades / trades.length : 0,
      grossProfit,
      grossLoss,
      totalFees: trades.reduce((sum, trade) => sum + trade.fees, 0),
      netProfit,
      averageTradeNetPnl: trades.length ? netProfit / trades.length : 0,
      netProfitFactor: netLosingPnl > 0
        ? netWinningPnl / netLosingPnl
        : netWinningPnl > 0 ? Infinity : 0,
      averageFoldReturnPct: folds.length
        ? folds.reduce((sum, fold) =>
          sum + (fold.result.finalEquity - fold.result.initialCapital) / fold.result.initialCapital, 0) / folds.length
        : 0,
      worstFoldDrawdown: folds.reduce((worst, fold) =>
        Math.max(worst, fold.result.maxDrawdown), 0),
    },
  };
}
