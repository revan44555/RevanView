# Backtest engine

RevanView has a deterministic, browser-side backtest execution core at
`src/services/backtest/engine.ts`, connected to the Strategy Tester for the active symbol and timeframe. The tester
can use chart-loaded candles or request an independent historical date range
through the adapter market-data contract.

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


## Entry order execution and liquidity assumptions

The Strategy Tester exposes three entry execution controls:

- **Market:** fills at the next candle open with configured adverse slippage.
- **Limit:** creates a one-candle immediate-or-cancel limit order using the
  previous completed signal candle close as its reference. A long limit is
  reference close plus the configured offset; a short limit is reference close
  minus the offset. The order fills only if the next candle's OHLC range reaches
  the limit, at the limit or a better opening price. Limit fills do not receive
  adverse slippage, because that would violate the limit price.
- **Maximum volume participation:** when configured, caps the entry fill
  quantity to the chosen percentage of the execution candle's reported volume.
  The Strategy Tester defaults to 10%. API callers that omit this optional
  setting retain the legacy uncapped entry behavior. The unfilled remainder is
  cancelled at that candle's close; it is not carried forward or assumed to
  have queue priority.

The trade ledger records requested quantity, actual filled quantity, filled
percentage, and entry order type. The fill model uses candle volume as a
simplified liquidity proxy. It cannot model order-book depth, queue position,
hidden liquidity, spread, market impact, or intrabar volume distribution.
Entry volume is capped, but stop, target, signal, and end-of-data exits still
close the remaining position fully. Treat those exit fills as idealized, not
as a guarantee of executable liquidity. A separate bid/ask and partial-exit
model remains future work.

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
- There is no multi-symbol portfolio allocator, parameter optimizer, or
  tick-level fill model yet. Rolling out-of-sample walk-forward evaluation and
  trade-level Monte Carlo bootstrap analysis are available; neither fits or
  optimizes strategy parameters.
- The engine supports one open position at a time. Entry orders can be market
  or one-candle limit IOC orders, and entry quantity is capped by a configurable
  fraction of the execution candle's reported volume. It does not simulate
  persistent order queues, order-book depth, bid/ask spread, or partial exits.
- There is no leverage, initial/maintenance margin, funding, mark-price, or
  liquidation model in this Backtest engine. Do not treat it as a Hyperliquid
  perpetual-futures simulator.
- The current execution model is a research/simulation tool, not a guarantee
  of live execution.


## Walk-forward out-of-sample evaluation

The independent Backtest module exports `runWalkForward` for chronological
rolling-window evaluation:

```ts
import { candleEngulfingStrategy, runWalkForward } from "@/services/backtest";

const evaluation = runWalkForward(
  candles,
  {
    initialCapital: 10_000,
    positionSize: 0.1,
    feeRate: 0.0005,
    slippageBps: 2,
  },
  { trainBars: 500, testBars: 100 },
  candleEngulfingStrategy,
);

console.log(evaluation.outOfSample);
```

Each fold uses the preceding `trainBars` as warm-up history and begins
execution only at the first test candle. Folds advance by `stepBars` (default:
`testBars`); overlapping test periods are rejected to prevent counting the
same out-of-sample candles more than once. A final shorter test fold is allowed,
and a 1,000-fold limit prevents accidental excessive workloads.
Each fold starts with the configured initial capital and closes any remaining
position at that fold's final candle, so fold returns are independent rather
than compounded. The aggregate reports combined out-of-sample trade metrics,
average fold return, and worst fold drawdown.

This runner evaluates the exact strategy instance supplied by the caller. It
does not train, refit, select, or optimize strategy parameters inside the
training window. The training window is historical signal warm-up only; do not
interpret this API as automated model fitting or parameter optimization.


## Monte Carlo trade-sequence analysis

The independent Backtest module exports `runMonteCarlo` to estimate how
different sequences of the observed closed trades could affect account equity:

```ts
import { runBacktest, runMonteCarlo, candleEngulfingStrategy } from "@/services/backtest";

const backtest = runBacktest(candles, config, candleEngulfingStrategy);
const distribution = runMonteCarlo(backtest, {
  simulations: 1_000,
  sampleSize: backtest.trades.length,
  seed: 12_345,
});

console.log(distribution.endingEquity, distribution.maxDrawdownPct);
```

Each simulation samples closed trades with replacement. The sampled trade return
is compounded using `trade.returnPct * positionSize`, preserving the configured
fractional position sizing. The seed makes the output reproducible. The result
reports ending-equity percentiles, close-to-close maximum-drawdown percentiles,
the simulated probability of finishing below initial capital, and the
probability of drawdown exceeding 20%. The runner accepts 100–10,000
simulations and limits each path to 100,000 sampled trades.

This is a trade-sequence bootstrap, not a market-path simulator. It assumes
observed trade outcomes are representative and independent when resampled.
It does not preserve serial correlation or regime dependence, model
intratrade OHLC drawdown, change spreads/slippage/fees, or model liquidation.
Maximum drawdown is measured at sampled trade closes only and will generally
understate intratrade risk. Results are sensitivity estimates, not forecasts
or guarantees. A meaningful sample requires enough representative closed
trades; very small samples can produce misleadingly narrow distributions.

## Paper-trading risk model

The demo engine separately persists paper-trading state in the current browser,
reserves margin for pending orders, models maker/taker fees and adverse execution
costs, and checks maintenance margin for liquidation. Local persistence is not
account synchronization, server-side enforcement, or a production trading ledger.

Order Flow, DOM, Footprint, Heatmap, and mandatory order-book features are
intentionally excluded.


## Strategy Tester interface and execution isolation

The Strategy Tester is available as a dedicated mobile workspace as well as the desktop bottom-panel tab. On phones it opens from the bottom navigation and uses a near-full-height sheet; the portfolio tabs are no longer the only route to the tester. Trade history and walk-forward fold results use compact cards on narrow screens and tables on wider screens.

Backtest, walk-forward, and Monte Carlo calculations run in a Vite module Web Worker. This keeps the main UI thread available while the simulation is processing. The chart candle fingerprint is memoized by candle-array identity to avoid recalculating it on every React render. The worker is terminated when the tester unmounts.

The volume participation limit is optional and disabled by default. This is deliberate: some adapters or historical datasets provide zero/missing volume even when their OHLC data is usable. If a user enables a volume cap, an execution candle with zero volume cannot fill an entry. The Strategy Tester reports zero/missing-volume coverage so this behavior is visible rather than appearing as an unexplained no-trade result.

The tester defaults to the candles currently supplied by the chart workspace. Users can also select an inclusive calendar-date range and load its candles independently through api.getCandlesWithMeta, which forwards epoch-millisecond fromMs and exclusive toMs bounds to the active adapter. The loaded range is scoped to the selected symbol and timeframe, sorted chronologically, and duplicate timestamps are removed before fingerprinting and simulation. Changing symbol or timeframe invalidates an in-flight range request; switching back to chart history clears the custom selection. The adapter contract requires historical data providers to honor the requested bounds. The UI reports the actual returned candle count and handles empty ranges; it cannot manufacture history that the configured provider does not supply. Persistent multi-range caching and provider-specific coverage/backfill metadata are not yet exposed by the generic adapter facade.

Worker isolation improves responsiveness but does not change the simulation model. The engine remains candle-based, with no tick-level fills, order-book queue, funding, or Pine Script runtime. Web Workers are not a security boundary and do not make client-side backtests tamper-proof.
