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
`BacktestStrategy` implementation through a small interface that receives only
a bounded window of completed raw OHLCV candles (never future bars) and returns
`LONG`, `SHORT`, or no signal. The history array and each candle passed to a
strategy are frozen copies, so strategy code cannot mutate the simulation's
source data. The built-in example is a two-candle bullish/bearish engulfing
price-action rule in `src/services/backtest/strategies/candleEngulfing.ts`.
It is a strategy rule, not a chart indicator. Execution, fees, slippage, risk
controls, trade ledger, and performance metrics remain independent of the
chart-indicator subsystem.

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

Signals are confirmed using completed candles and orders fill at the next
candle's open to avoid look-ahead bias. The result contains the strategy
identity, trade ledger, equity curve, net P&L, win rate, gross and net profit
factors, total fees, average win/loss, expectancy, average trade duration,
consecutive win/loss streaks, long/short counts, exposure, and maximum
drawdown. The UI fingerprints all candle OHLCV fields and invalidates results
when any input candle or backtest parameter changes.

## Drawdown and OHLC execution assumptions

OHLC bars do not contain the order of intrabar ticks. RevanView therefore
documents and applies deterministic conservative assumptions:

- A stop is prioritized if both stop-loss and take-profit are touched in the
  same candle.
- When only a take-profit is touched, the adverse OHLC extreme is included in
  drawdown before the target exit. This avoids hiding a possible adverse move
  earlier in the candle.
- While a position remains open, the favorable extreme updates the high-water
  mark before the adverse extreme is measured. This is a conservative
  high-water-to-trough estimate, not a reconstruction of the actual tick path.
- A signal reversal closes the existing position at the next candle open. The
  realized gap P&L is recorded in drawdown before a reverse position is opened.
- Stop-market exits that gap through the stop use the adverse opening price.
  Exit slippage and estimated exit fees are included in marked equity.

Maximum drawdown is therefore an OHLC estimate, not tick-level path
reconstruction. It should not be interpreted as a guaranteed bound on live
intrabar drawdown.

## Performance metric definitions

- **Gross profit/loss:** positive and negative trade P&L before commissions.
- **Gross profit factor:** gross winning P&L divided by absolute gross losing P&L.
- **Net profit factor:** net winning P&L divided by absolute net losing P&L,
  after entry and exit commissions. The legacy `profitFactor` field remains
  an alias of `netProfitFactor`.
- **Average win/loss:** mean net P&L among winning/losing closed trades;
  average loss is reported as a positive magnitude.
- **Expectancy:** mean net P&L per closed trade.
- **Total fees:** entry plus exit commissions for all closed trades.
- **Average trade duration:** mean elapsed time in seconds, normalizing
  millisecond-based candle timestamps.
- **Exposure:** fraction of simulated execution bars during which a position
  was active.
- **Maximum consecutive wins/losses:** longest uninterrupted winning and
  losing trade sequences; breakeven trades reset both sequences.

## Current limitations

- The built-in example is a single engulfing price-action strategy, not a Pine
  Script interpreter.
- There is no multi-symbol portfolio allocator, parameter optimizer,
  walk-forward runner, Monte Carlo analysis, or tick-level fill model yet.
- The engine supports one open position at a time and market-style next-open
  signal execution; it does not yet simulate resting limit orders, partial
  fills, volume participation, or a separate bid/ask spread model.
- There is no leverage, initial/maintenance margin, funding, mark-price, or
  liquidation model in this Backtest engine. Do not treat it as a Hyperliquid
  perpetual-futures simulator.
- The current execution model is a research/simulation tool, not a guarantee
  of live execution.

## Paper-trading risk model

The demo engine separately persists paper-trading state in the current browser,
reserves margin for pending orders, models maker/taker fees and adverse execution
costs, and checks maintenance margin for liquidation. Local persistence is not
account synchronization, server-side enforcement, or a production trading ledger.

Order Flow, DOM, Footprint, Heatmap, and mandatory order-book features are
intentionally excluded.
