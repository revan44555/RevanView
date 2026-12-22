import type { BacktestResult } from "./engine.ts";

export type MonteCarloConfig = {
  simulations?: number;
  /** Number of trades sampled with replacement in each simulated path. */
  sampleSize?: number;
  /** Seed makes the bootstrap reproducible. */
  seed?: number;
};

export type MonteCarloResult = {
  simulations: number;
  sampleSize: number;
  seed: number;
  initialCapital: number;
  endingEquity: { p5: number; median: number; p95: number; mean: number; min: number; max: number };
  maxDrawdownPct: { p5: number; median: number; p95: number; mean: number; max: number };
  probabilityOfLossPct: number;
  probabilityOfDrawdownOver20Pct: number;
  paths: { endingEquity: number; maxDrawdownPct: number }[];
};

function quantile(sorted: number[], percentile: number): number {
  if (sorted.length === 0) return 0;
  const index = (sorted.length - 1) * percentile;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  return sorted[lower]! * (1 - weight) + sorted[upper]! * weight;
}

/**
 * Trade-level bootstrap with replacement. Each sampled trade compounds its
 * observed position return (trade.returnPct * configured positionSize and
 * actual filled fraction). This estimates close-to-close trade-sequence risk;
 * it cannot recreate
 * intratrade OHLC drawdown, market regime dependence, or execution changes.
 */
export function runMonteCarlo(
  backtest: BacktestResult,
  config: MonteCarloConfig = {},
): MonteCarloResult {
  const simulations = config.simulations ?? 1_000;
  const sampleSize = config.sampleSize ?? backtest.trades.length;
  const seed = config.seed ?? 12_345;
  if (!Number.isInteger(simulations) || simulations < 100 || simulations > 10_000) {
    throw new Error("simulations must be an integer between 100 and 10000.");
  }
  if (backtest.trades.length === 0) {
    throw new Error("Monte Carlo requires at least one closed backtest trade.");
  }
  if (!Number.isInteger(sampleSize) || sampleSize < 1 || sampleSize > 100_000) {
    throw new Error("sampleSize must be an integer between 1 and 100000.");
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
    throw new Error("seed must be an unsigned 32-bit integer.");
  }
  if (!Number.isFinite(backtest.initialCapital) || backtest.initialCapital <= 0 ||
      !Number.isFinite(backtest.config.positionSize) || backtest.config.positionSize <= 0 ||
      backtest.config.positionSize > 1) {
    throw new Error("Backtest capital and position size must be valid.");
  }
  for (const trade of backtest.trades) {
    if (!Number.isFinite(trade.returnPct) || trade.returnPct <= -1) {
      throw new Error("Trade returns must be finite and greater than -100%.");
    }
  }

  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };

  const paths: MonteCarloResult["paths"] = [];
  for (let simulation = 0; simulation < simulations; simulation += 1) {
    let equity = backtest.initialCapital;
    let peak = equity;
    let maxDrawdownPct = 0;
    for (let tradeIndex = 0; tradeIndex < sampleSize; tradeIndex += 1) {
      const sampledTrade = backtest.trades[Math.floor(random() * backtest.trades.length)]!;
      // returnPct is measured against the actually filled notional. Scale the
      // configured account allocation by the fraction of the requested order
      // that was filled; BacktestTrade.filledPct is a 0..1 ratio.
      const filledFraction = Math.min(1, Math.max(0, sampledTrade.filledPct ?? 1));
      const accountReturn = sampledTrade.returnPct * backtest.config.positionSize * filledFraction;
      equity *= 1 + accountReturn;
      peak = Math.max(peak, equity);
      if (peak > 0) maxDrawdownPct = Math.max(maxDrawdownPct, (peak - equity) / peak);
    }
    paths.push({ endingEquity: equity, maxDrawdownPct });
  }

  const ending = paths.map((path) => path.endingEquity).sort((a, b) => a - b);
  const drawdowns = paths.map((path) => path.maxDrawdownPct).sort((a, b) => a - b);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    simulations,
    sampleSize,
    seed,
    initialCapital: backtest.initialCapital,
    endingEquity: {
      p5: quantile(ending, 0.05),
      median: quantile(ending, 0.5),
      p95: quantile(ending, 0.95),
      mean: mean(ending),
      min: ending[0]!,
      max: ending[ending.length - 1]!,
    },
    maxDrawdownPct: {
      p5: quantile(drawdowns, 0.05),
      median: quantile(drawdowns, 0.5),
      p95: quantile(drawdowns, 0.95),
      mean: mean(drawdowns),
      max: drawdowns[drawdowns.length - 1]!,
    },
    probabilityOfLossPct: paths.filter((path) => path.endingEquity < backtest.initialCapital).length / simulations,
    probabilityOfDrawdownOver20Pct: paths.filter((path) => path.maxDrawdownPct > 0.2).length / simulations,
    paths,
  };
}
