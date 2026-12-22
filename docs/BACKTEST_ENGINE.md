# Backtest engine

RevanView has a deterministic, browser-side backtest execution core at
`src/services/backtest/engine.ts`, connected to the bottom-panel Strategy Tester
for the active chart symbol and timeframe.

## Strict module boundary

Chart indicators are a separate chart-analysis feature, like indicators in
TradingView. They are calculated and rendered only by the chart-indicator system.
The Backtest engine and its strategies must never import, invoke, reuse, or depend
on chart-indicator implementations or indicator outputs. Indicator names and
indicator parameter controls do not belong in Strategy Tester.

The Backtest execution engine is strategy-agnostic. It accepts a
`BacktestStrategy` implementation through a small interface that receives only a bounded window of completed raw OHLCV candles (never future bars)
and returns `LONG`, `SHORT`, or no signal. The
built-in example is a two-candle bullish/bearish engulfing price-action rule in
`src/services/backtest/strategies/candleEngulfing.ts`. It is a strategy rule,
not a chart indicator. Execution, fees, slippage, risk controls, trade ledger,
and performance metrics remain independent of the chart-indicator subsystem.

## API

```ts
import { candleEngulfingStrategy, runBacktest } from "@/services/backtest";

const result = runBacktest(candles, {
  initialCapital: 10_000,
  positionSize: 0.1,
  feeRate: 0.0005,
  slippageBps: 2,
  stopLossPct: 0.02,
  takeProfitPct: 0.04,
  allowShort: false,
}, candleEngulfingStrategy);
```

Signals are confirmed using completed candles and orders fill at the next candle's
open to avoid look-ahead bias. The result contains the strategy identity, trade
ledger, equity curve, net P&L, win rate, profit factor, and conservative
OHLC-based intrabar maximum drawdown. The UI fingerprints all candle OHLCV fields
and invalidates results when any input candle or backtest parameter changes.

## Current limitations

- The built-in example is a single engulfing price-action strategy, not a Pine Script interpreter.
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
intentionally excluded.
