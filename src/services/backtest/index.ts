export { fingerprintCandles, runBacktest } from "./engine.ts";
export type { BacktestConfig, BacktestResult, BacktestTrade, BacktestStrategy } from "./engine.ts";
export { candleEngulfingStrategy } from "./strategies/candleEngulfing.ts";
export type { BacktestSignal } from "./strategies/types.ts";
export { runWalkForward } from "./walkForward.ts";
export type { WalkForwardConfig, WalkForwardFold, WalkForwardResult } from "./walkForward.ts";
export { runMonteCarlo } from "./monteCarlo.ts";
export type { MonteCarloConfig, MonteCarloResult } from "./monteCarlo.ts";
