# Backtest engine

RevanView now has a deterministic, browser-side strategy backtest core at
`src/services/backtest/engine.ts`, connected to the bottom-panel Strategy Tester
for the active chart symbol and timeframe.

## API

```ts
import { runBacktest } from "@/services/backtest";

const result = runBacktest(candles, {
  strategy: "EMA_CROSSOVER", // SMA_CROSSOVER | EMA_CROSSOVER | RSI_MEAN_REVERSION
  initialCapital: 10_000,
  fastPeriod: 9,
  slowPeriod: 21,
  positionSize: 0.1,
  feeRate: 0.0005,
  slippageBps: 2,
  stopLossPct: 0.02,
  takeProfitPct: 0.04,
  allowShort: false,
});

// RSI_MEAN_REVERSION uses rsiPeriod, rsiOversold, and rsiOverbought
// instead of fastPeriod/slowPeriod (defaults: 14, 30, and 70).
```

Signals are calculated from completed candles and filled at the next candle's
open to avoid look-ahead bias. The result contains an individual trade ledger,
equity curve, net P&L, win rate, profit factor, and conservative OHLC-based
intrabar maximum drawdown. Intrabar drawdown assumes the favorable extreme occurs
before the adverse extreme when OHLC ordering is unknown. The UI fingerprints
all candle OHLCV fields and invalidates results when any input candle or strategy
parameter changes. The Strategy Tester supports three built-in signal models, each calculated
inside the backtest engine: SMA crossover, EMA crossover, and RSI mean reversion.
The UI lets the user select a strategy and configure its periods/thresholds,
position size, commission, slippage, stop-loss, take-profit, and short entries.

## Current limitations

- Built-in strategies are limited to SMA crossover, EMA crossover, and RSI mean reversion; this is not a Pine Script interpreter.
- There is no multi-symbol portfolio allocator, parameter optimizer, walk-forward
  runner, or tick-level fill model yet.
- Stop/target collisions in one OHLC candle use the conservative stop-first rule.
- Intrabar drawdown is an OHLC estimate, not tick-level path reconstruction.
- The engine is a research/simulation tool, not a guarantee of live execution.

## Paper-trading risk model

The demo engine separately persists paper-trading state in the current browser,
reserves margin for pending orders, models maker/taker fees and adverse execution
costs, and checks maintenance margin for liquidation. Local persistence is not
account synchronization, server-side enforcement, or a production trading ledger.

Order Flow, DOM, Footprint, Heatmap, and mandatory order-book features are
intentionally excluded. RevanView remains focused on TradingView-style charting
and technical analysis.
