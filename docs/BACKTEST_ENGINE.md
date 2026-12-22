# Backtest engine

RevanView now has a deterministic, browser-side SMA-crossover backtest core at
`src/services/backtest/engine.ts`, connected to the bottom-panel Strategy Tester
for the active chart symbol and timeframe.

## API

```ts
import { runSmaBacktest } from "@/services/backtest";

const result = runSmaBacktest(candles, {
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
```

Signals are calculated from completed candles and filled at the next candle's
open to avoid look-ahead bias. The result contains an individual trade ledger,
equity curve, net P&L, win rate, profit factor, and conservative OHLC-based
intrabar maximum drawdown. Intrabar drawdown assumes the favorable extreme occurs
before the adverse extreme when OHLC ordering is unknown. The UI fingerprints
all candle OHLCV fields and invalidates results when any input candle or strategy
parameter changes. The UI lets
the user configure moving-average periods, position size, commission, slippage,
stop-loss, take-profit, and whether short entries are allowed.

## Current limitations

- The first strategy is SMA crossover; this is not a Pine Script interpreter.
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
