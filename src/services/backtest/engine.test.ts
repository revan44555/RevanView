import { describe, expect, it } from "vitest";
import { fingerprintCandles, runBacktest } from "./engine.ts";
import { runWalkForward } from "./walkForward.ts";
import { runMonteCarlo } from "./monteCarlo.ts";
import type { Candle } from "../schemas.ts";
import { readFileSync } from "node:fs";
import { candleEngulfingStrategy } from "./strategies/candleEngulfing.ts";
import type { BacktestStrategy } from "./strategies/types.ts";

function candles(closes: number[]): Candle[] {
  return closes.map((close, index) => ({
    time: index + 1,
    open: close,
    high: close * 1.02,
    low: close * 0.98,
    close,
    volume: 100,
  }));
}

const config = {
  initialCapital: 10_000,
  positionSize: 0.5,
  feeRate: 0.001,
  slippageBps: 0,
};

describe("fingerprintCandles", () => {
  it("is stable for identical input and changes when any OHLCV field changes", () => {
    const base = candles([10, 11, 12]);
    const fingerprint = fingerprintCandles(base);
    expect(fingerprintCandles(base)).toBe(fingerprint);
    for (const field of ["time", "open", "high", "low", "close", "volume"] as const) {
      const changed = base.map((candle) => ({ ...candle }));
      changed[1]![field] += 1;
      expect(fingerprintCandles(changed)).not.toBe(fingerprint);
    }
  });
});

describe("runBacktest candle price-action strategy", () => {
  function engulfingBars(): Candle[] {
    const bars = candles([10, 9, 8, 9, 10, 11, 12]);
    bars[2] = { ...bars[2]!, open: 9, close: 8, high: 9.2, low: 7.8 };
    bars[3] = { ...bars[3]!, open: 7.5, close: 9.5, high: 9.7, low: 7.3 };
    return bars;
  }

  it("confirms a bullish engulfing pattern at close and fills at the next open", () => {
    const bars = engulfingBars();
    const result = runBacktest(bars, config, candleEngulfingStrategy);
    expect(result.totalTrades).toBe(1);
    expect(result.trades[0]!.side).toBe("LONG");
    expect(result.trades[0]!.entryTime).toBe(5);
    expect(result.trades[0]!.entryPrice).toBe(10);
    expect(result.trades[0]!.exitReason).toBe("END_OF_DATA");
  });

  it("reverses on bearish engulfing patterns when shorting is enabled", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 12, 13]);
    bars[2] = { ...bars[2]!, open: 9, close: 8, high: 9.2, low: 7.8 };
    bars[3] = { ...bars[3]!, open: 7.5, close: 9.5, high: 9.7, low: 7.3 };
    bars[4] = { ...bars[4]!, open: 8, close: 10, high: 10.2, low: 7.8 };
    bars[5] = { ...bars[5]!, open: 10.5, close: 7.5, high: 10.7, low: 7.3 };
    const result = runBacktest(bars, { ...config, allowShort: true }, candleEngulfingStrategy);
    expect(result.trades.length).toBeGreaterThan(1);
    expect(result.trades[0]!.side).toBe("LONG");
    expect(result.trades[0]!.exitReason).toBe("SIGNAL");
    expect(result.trades[1]!.side).toBe("SHORT");
  });

  it("includes entry and exit commissions in net P&L", () => {
    const result = runBacktest(engulfingBars(), config, candleEngulfingStrategy);
    for (const trade of result.trades) {
      expect(trade.fees).toBeGreaterThan(0);
      expect(trade.netPnl).toBeCloseTo(trade.grossPnl - trade.fees, 8);
    }
  });

  it("fills a stop at the adverse open when the market gaps through it", () => {
    const bars = engulfingBars();
    bars[5]!.open = 9.2;
    bars[5]!.high = 9.8;
    bars[5]!.low = 8.8;
    bars[5]!.close = 9.4;
    const result = runBacktest(bars, { ...config, stopLossPct: 0.05, feeRate: 0 }, candleEngulfingStrategy);
    expect(result.trades[0]!.exitReason).toBe("STOP_LOSS");
    expect(result.trades[0]!.exitPrice).toBe(9.2);
  });

  it("rejects inconsistent OHLC ranges and unsorted timestamps", () => {
    const malformed = engulfingBars();
    malformed[3]!.high = 7;
    expect(() => runBacktest(malformed, config, candleEngulfingStrategy)).toThrow(/valid OHLC/);
    const unsorted = engulfingBars();
    unsorted[2]!.time = unsorted[1]!.time;
    expect(() => runBacktest(unsorted, config, candleEngulfingStrategy)).toThrow(/strictly increasing/);
  });

  it("uses stop-first execution when stop and target are both touched in one candle", () => {
    const bars = engulfingBars();
    bars[4] = { ...bars[4]!, open: 10, high: 10.6, low: 9.4, close: 10.1 };
    const result = runBacktest(
      bars,
      { ...config, stopLossPct: 0.05, takeProfitPct: 0.05, feeRate: 0 },
      candleEngulfingStrategy,
    );
    expect(result.trades[0]!.exitReason).toBe("STOP_LOSS");
    expect(result.trades[0]!.exitPrice).toBe(9.5);
  });

  it("does not create a short trade when shorting is disabled", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 12, 13]);
    bars[2] = { ...bars[2]!, open: 9, close: 8, high: 9.2, low: 7.8 };
    bars[3] = { ...bars[3]!, open: 7.5, close: 9.5, high: 9.7, low: 7.3 };
    bars[4] = { ...bars[4]!, open: 8, close: 10, high: 10.2, low: 7.8 };
    bars[5] = { ...bars[5]!, open: 10.5, close: 7.5, high: 10.7, low: 7.3 };
    const result = runBacktest(bars, config, candleEngulfingStrategy);
    expect(result.trades.every((trade) => trade.side === "LONG")).toBe(true);
  });

  it("supports an injected raw-candle strategy without any indicator dependency", () => {
    const strategy: BacktestStrategy = {
      id: "test-green-candle",
      name: "Green candle test",
      lookbackBars: 1,
      getSignal: (history) =>
        history.length === 1 && history[0]!.close > history[0]!.open ? "LONG" : null,
    };
    const bars = candles([10, 11, 12]);
    bars[0] = { ...bars[0]!, open: 9, close: 10, high: 10.2, low: 8.8 };
    const result = runBacktest(bars, config, strategy);
    expect(result.strategy).toEqual({ id: "test-green-candle", name: "Green candle test" });
    expect(result.trades[0]!.entryTime).toBe(2);
  });

  it("passes strategies frozen copies without exposing mutable source candles", () => {
    const bars = candles([10, 11, 12]);
    const original = bars.map((bar) => ({ ...bar }));
    const strategy: BacktestStrategy = {
      id: "immutable-history",
      name: "Immutable history",
      lookbackBars: 1,
      getSignal: (history) => {
        expect(Object.isFrozen(history)).toBe(true);
        expect(Object.isFrozen(history[0])).toBe(true);
        expect(() => { (history[0] as Candle).close = 999; }).toThrow();
        expect(() => { (history as Candle[]).push(history[0]!); }).toThrow();
        return null;
      },
    };

    runBacktest(bars, config, strategy);
    expect(bars).toEqual(original);
  });

  it("handles short take-profit exits and millisecond trade durations", () => {
    const strategy: BacktestStrategy = {
      id: "short-on-red",
      name: "Short on red candle",
      lookbackBars: 1,
      getSignal: (history) => history[0]!.close < history[0]!.open ? "SHORT" : null,
    };
    const bars = candles([99, 100, 92]);
    bars[0] = { ...bars[0]!, time: 1_700_000_000_000, open: 100, high: 101, low: 98, close: 99 };
    bars[1] = { ...bars[1]!, time: 1_700_000_060_000, open: 100, high: 101, low: 99, close: 100 };
    bars[2] = {
      ...bars[2]!,
      time: 1_700_000_120_000,
      open: 100,
      high: 101,
      low: 89,
      close: 92,
    };

    const result = runBacktest(bars, {
      ...config,
      feeRate: 0,
      takeProfitPct: 0.1,
      allowShort: true,
    }, strategy);

    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]!.side).toBe("SHORT");
    expect(result.trades[0]!.exitReason).toBe("TAKE_PROFIT");
    expect(result.trades[0]!.entryPrice).toBe(100);
    expect(result.trades[0]!.exitPrice).toBe(90);
    expect(result.averageTradeDuration).toBe(60);
  });

  it("rejects slippage that could reduce a sell fill to zero", () => {
    expect(() => runBacktest(engulfingBars(), { ...config, slippageBps: 10_000 }, candleEngulfingStrategy))
      .toThrow(/slippageBps/);
  });

  it("does not trade when no engulfing price-action pattern occurs", () => {
    const bars = candles([10, 11, 12, 13, 14]);
    const result = runBacktest(bars, config, candleEngulfingStrategy);
    expect(result.totalTrades).toBe(0);
    expect(result.finalEquity).toBe(config.initialCapital);
  });

  it("rejects malformed strategy definitions and insufficient lookback history", () => {
    const malformed = { ...candleEngulfingStrategy, lookbackBars: 0 } as BacktestStrategy;
    expect(() => runBacktest(engulfingBars(), config, malformed)).toThrow(/valid independent backtest strategy/);
    expect(() => runBacktest(candles([10, 11]), config, candleEngulfingStrategy)).toThrow(/Not enough candles/);
  });

  it("measures conservative intrabar drawdown from OHLC extremes", () => {
    const bars = engulfingBars();
    bars[4] = { ...bars[4]!, open: 10, high: 10.2, low: 9.8, close: 10.1 };
    bars[5] = { ...bars[5]!, open: 10.1, high: 12, low: 8, close: 10.5 };
    bars[6] = { ...bars[6]!, open: 10.5, high: 10.7, low: 10.3, close: 10.6 };
    const result = runBacktest(bars, { ...config, feeRate: 0 }, candleEngulfingStrategy);
    expect(result.maxDrawdown).toBeCloseTo(2_000 / 11_000, 8);
  });

  it("includes an adverse excursion before a target-only intrabar exit in drawdown", () => {
    const strategy: BacktestStrategy = {
      id: "green-bar-entry",
      name: "Green bar entry",
      lookbackBars: 1,
      getSignal: (history) => history[0]!.close > history[0]!.open ? "LONG" : null,
    };
    const bars = candles([100, 108]);
    bars[0] = { ...bars[0]!, open: 99, high: 101, low: 98, close: 100 };
    bars[1] = { ...bars[1]!, open: 100, high: 111, low: 95, close: 108 };
    const result = runBacktest(bars, {
      ...config,
      feeRate: 0,
      stopLossPct: 0.1,
      takeProfitPct: 0.1,
    }, strategy);
    expect(result.trades[0]!.exitReason).toBe("TAKE_PROFIT");
    expect(result.trades[0]!.exitPrice).toBeCloseTo(110, 8);
    expect(result.maxDrawdown).toBeCloseTo(0.025, 8);
    expect(result.finalEquity).toBeCloseTo(10_500, 8);
  });

  it("records a gap loss at a signal exit before opening the reverse position", () => {
    const strategy: BacktestStrategy = {
      id: "reverse-on-candle-color",
      name: "Reverse on candle color",
      lookbackBars: 1,
      getSignal: (history) => {
        const bar = history[0]!;
        return bar.close > bar.open ? "LONG" : bar.close < bar.open ? "SHORT" : null;
      },
    };
    const bars = candles([101, 99, 80]);
    bars[0] = { ...bars[0]!, open: 100, high: 101, low: 99, close: 101 };
    bars[1] = { ...bars[1]!, open: 100, high: 101, low: 99, close: 99 };
    bars[2] = { ...bars[2]!, open: 80, high: 81, low: 79, close: 80 };
    const result = runBacktest(bars, { ...config, feeRate: 0, allowShort: true }, strategy);
    expect(result.trades[0]!.exitReason).toBe("SIGNAL");
    expect(result.trades[0]!.exitPrice).toBe(80);
    expect(result.maxDrawdown).toBeGreaterThanOrEqual(0.104);
  });

  it("reports separate gross and net profit factors and trade-level statistics", () => {
    const strategy: BacktestStrategy = {
      id: "green-bar-entry",
      name: "Green bar entry",
      lookbackBars: 1,
      getSignal: (history) => history[0]!.close > history[0]!.open ? "LONG" : null,
    };
    const bars = candles([100, 108]);
    bars[0] = { ...bars[0]!, open: 99, high: 101, low: 98, close: 100 };
    bars[1] = { ...bars[1]!, open: 100, high: 111, low: 95, close: 108 };
    const result = runBacktest(bars, {
      ...config,
      feeRate: 0.001,
      takeProfitPct: 0.1,
    }, strategy);
    const trade = result.trades[0]!;
    expect(result.grossProfit).toBeCloseTo(trade.grossPnl, 8);
    expect(result.grossLoss).toBe(0);
    expect(result.grossProfitFactor).toBe(Infinity);
    expect(result.netProfitFactor).toBe(Infinity);
    expect(result.profitFactor).toBe(result.netProfitFactor);
    expect(result.totalFees).toBeCloseTo(trade.fees, 8);
    expect(result.averageWin).toBeCloseTo(trade.netPnl, 8);
    expect(result.averageLoss).toBe(0);
    expect(result.expectancy).toBeCloseTo(trade.netPnl, 8);
    expect(result.longTrades).toBe(1);
    expect(result.shortTrades).toBe(0);
    expect(result.exposurePct).toBe(1);
  });

  it("reconciles final equity with the sum of closed net trade P&L", () => {
    const result = runBacktest(engulfingBars(), config, candleEngulfingStrategy);
    const realizedNetPnl = result.trades.reduce((sum, trade) => sum + trade.netPnl, 0);
    expect(result.finalEquity).toBeCloseTo(result.initialCapital + realizedNetPnl, 8);
  });

  it("reports finite drawdown and closes open positions at end of data", () => {
    const result = runBacktest(engulfingBars(), config);
    expect(result.trades.at(-1)?.exitReason).toBe("END_OF_DATA");
    expect(Number.isFinite(result.maxDrawdown)).toBe(true);
    expect(result.finalEquity).toBeGreaterThan(0);
  });
});

describe("Backtest architecture boundary", () => {
  it("does not import chart-indicator modules into the engine or strategy implementation", () => {
    const engineSource = readFileSync("src/services/backtest/engine.ts", "utf8");
    const strategySource = readFileSync("src/services/backtest/strategies/candleEngulfing.ts", "utf8");
    const typesSource = readFileSync("src/services/backtest/strategies/types.ts", "utf8");
    const indexSource = readFileSync("src/services/backtest/index.ts", "utf8");
    const importPattern = /\bfrom\s+["'][^"']*(?:indicator|useIndicators)[^"']*["']/i;
    expect(engineSource).not.toMatch(importPattern);
    expect(strategySource).not.toMatch(importPattern);
    expect(typesSource).not.toMatch(importPattern);
    expect(indexSource).not.toMatch(importPattern);
    expect([engineSource, strategySource, typesSource, indexSource].join("\\n"))
      .not.toMatch(/SMA_CROSSOVER|EMA_CROSSOVER|RSI_MEAN_REVERSION|runSmaBacktest/);
  });
});


describe("runWalkForward", () => {
  it("keeps training bars as warm-up and executes only in chronological test windows", () => {
    const bars = candles([10, 11, 12, 13, 14, 15, 16]);
    bars.forEach((bar) => {
      bar.open = bar.close - 1;
      bar.high = bar.close + 0.5;
      bar.low = bar.open - 0.5;
    });
    const strategy: BacktestStrategy = {
      id: "green-candle-walk-forward",
      name: "Green candle walk-forward",
      lookbackBars: 1,
      getSignal: (history) => history[0]!.close > history[0]!.open ? "LONG" : null,
    };

    const result = runWalkForward(
      bars,
      { ...config, feeRate: 0 },
      { trainBars: 3, testBars: 2 },
      strategy,
    );

    expect(result.folds).toHaveLength(2);
    expect(result.folds[0]!.trainStartTime).toBe(bars[0]!.time);
    expect(result.folds[0]!.trainEndTime).toBe(bars[2]!.time);
    expect(result.folds[0]!.testStartTime).toBe(bars[3]!.time);
    expect(result.folds[0]!.result.trades[0]!.entryTime).toBe(bars[3]!.time);
    expect(result.folds[1]!.trainStartTime).toBe(bars[2]!.time);
    expect(result.folds[1]!.testStartTime).toBe(bars[5]!.time);
    expect(result.folds[1]!.result.trades[0]!.entryTime).toBe(bars[5]!.time);
    expect(result.outOfSample.totalTrades).toBe(
      result.folds.reduce((sum, fold) => sum + fold.result.totalTrades, 0),
    );
    expect(result.outOfSample.netProfit).toBeCloseTo(
      result.folds.reduce((sum, fold) => sum + fold.result.netProfit, 0),
      8,
    );
  });

  it("rejects invalid windows and insufficient history", () => {
    const strategy: BacktestStrategy = {
      id: "noop",
      name: "No-op",
      lookbackBars: 2,
      getSignal: () => null,
    };
    expect(() => runWalkForward(candles([1, 2, 3]), config, { trainBars: 1, testBars: 1 }, strategy))
      .toThrow(/trainBars/);
    expect(() => runWalkForward(candles([1, 2, 3]), config, { trainBars: 2, testBars: 0 }, strategy))
      .toThrow(/testBars/);
    expect(() => runWalkForward(candles([1, 2, 3]), config, { trainBars: 3, testBars: 1 }, strategy))
      .toThrow(/Not enough candles/);
    expect(() => runWalkForward(candles([1, 2, 3, 4, 5]), config, {
      trainBars: 2,
      testBars: 2,
      stepBars: 1,
    }, strategy)).toThrow(/prevent overlapping/);
  });

  it("does not change source candle data", () => {
    const bars = candles([10, 11, 12, 13, 14]);
    const before = bars.map((bar) => ({ ...bar }));
    const strategy: BacktestStrategy = {
      id: "noop",
      name: "No-op",
      lookbackBars: 1,
      getSignal: () => null,
    };
    runWalkForward(bars, config, { trainBars: 2, testBars: 2 }, strategy);
    expect(bars).toEqual(before);
  });
});


describe("runMonteCarlo", () => {
  function backtestWithTrades() {
    const bars = candles([10, 11, 12, 11, 10, 9, 10]);
    const strategy: BacktestStrategy = {
      id: "alternating-test",
      name: "Alternating test strategy",
      lookbackBars: 1,
      getSignal: (history) => history[0]!.close === 10 ? "LONG" :
        history[0]!.close === 12 ? "SHORT" :
        history[0]!.close === 9 ? "LONG" : null,
    };
    return runBacktest(bars, { ...config, feeRate: 0 }, strategy);
  }

  it("is deterministic for a fixed seed and returns ordered distribution statistics", () => {
    const result = backtestWithTrades();
    const first = runMonteCarlo(result, { simulations: 250, seed: 42 });
    const second = runMonteCarlo(result, { simulations: 250, seed: 42 });
    expect(first).toEqual(second);
    expect(first.paths).toHaveLength(250);
    expect(first.endingEquity.p5).toBeLessThanOrEqual(first.endingEquity.median);
    expect(first.endingEquity.median).toBeLessThanOrEqual(first.endingEquity.p95);
    expect(first.maxDrawdownPct.p5).toBeLessThanOrEqual(first.maxDrawdownPct.p95);
    expect(first.probabilityOfLossPct).toBeGreaterThanOrEqual(0);
    expect(first.probabilityOfLossPct).toBeLessThanOrEqual(1);
  });

  it("rejects invalid simulation settings and a backtest without closed trades", () => {
    const result = backtestWithTrades();
    expect(() => runMonteCarlo(result, { simulations: 99 })).toThrow(/simulations/);
    expect(() => runMonteCarlo(result, { sampleSize: 0 })).toThrow(/sampleSize/);
    expect(() => runMonteCarlo(result, { seed: -1 })).toThrow(/seed/);
    const empty = runBacktest(candles([10, 11, 12]), config, {
      id: "no-signals",
      name: "No signals",
      lookbackBars: 1,
      getSignal: () => null,
    });
    expect(() => runMonteCarlo(empty)).toThrow(/at least one closed/);
  });
});


describe("Backtest entry order execution", () => {
  const greenSignal: BacktestStrategy = {
    id: "green-signal",
    name: "Green signal",
    lookbackBars: 1,
    getSignal: (history) => history[0]!.close > history[0]!.open ? "LONG" : null,
  };

  function signalBars(): Candle[] {
    const bars = candles([100, 101]);
    bars[0] = { ...bars[0]!, open: 99, high: 101, low: 98, close: 100 };
    bars[1] = { ...bars[1]!, open: 100, high: 103, low: 98, close: 102 };
    return bars;
  }

  it("fills a limit entry at its limit or better without adverse market slippage", () => {
    const result = runBacktest(signalBars(), {
      ...config,
      feeRate: 0,
      slippageBps: 50,
      entryOrderType: "LIMIT",
      limitOffsetBps: 0,
    }, greenSignal);
    expect(result.totalTrades).toBe(1);
    expect(result.trades[0]!.entryPrice).toBe(100);
    expect(result.trades[0]!.entryOrderType).toBe("LIMIT");
    expect(result.trades[0]!.filledPct).toBeCloseTo(1, 8);
  });

  it("does not fill a limit order when the next candle never reaches its limit", () => {
    const bars = signalBars();
    bars[1] = { ...bars[1]!, open: 101, high: 103, low: 101, close: 102 };
    const result = runBacktest(bars, {
      ...config,
      entryOrderType: "LIMIT",
      limitOffsetBps: 0,
    }, greenSignal);
    expect(result.totalTrades).toBe(0);
  });

  it("caps entry quantity by candle volume participation and records the partial fill", () => {
    const bars = signalBars();
    bars[1]!.volume = 2;
    const result = runBacktest(bars, {
      ...config,
      feeRate: 0,
      maxVolumeParticipationPct: 10,
    }, greenSignal);
    const trade = result.trades[0]!;
    expect(trade.requestedQuantity).toBeCloseTo(50, 8);
    expect(trade.quantity).toBeCloseTo(0.2, 8);
    expect(trade.filledPct).toBeCloseTo(0.004, 8);
  });

  it("validates order type, limit offset, and volume participation", () => {
    const bars = signalBars();
    expect(() => runBacktest(bars, { ...config, entryOrderType: "STOP" as "MARKET" }, greenSignal))
      .toThrow(/entryOrderType/);
    expect(() => runBacktest(bars, { ...config, limitOffsetBps: -1 }, greenSignal))
      .toThrow(/limitOffsetBps/);
    expect(() => runBacktest(bars, { ...config, maxVolumeParticipationPct: 0 }, greenSignal))
      .toThrow(/maxVolumeParticipationPct/);
  });
});

describe("Monte Carlo partial-fill sizing", () => {
  it("scales simulated account returns by the actual filled fraction", () => {
    const bars: Candle[] = [
      { time: 1, open: 99, high: 101, low: 98, close: 100, volume: 100 },
      { time: 2, open: 100, high: 103, low: 98, close: 102, volume: 2 },
    ];
    const strategy: BacktestStrategy = {
      id: "mc-partial-fill",
      name: "Monte Carlo partial fill fixture",
      lookbackBars: 1,
      getSignal: (history) => history[0]!.close > history[0]!.open ? "LONG" : null,
    };
    const baseConfig = { ...config, feeRate: 0, slippageBps: 0, positionSize: 0.5 };
    const fullFill = runBacktest(bars, baseConfig, strategy);
    const partialFill = runBacktest(
      bars,
      { ...baseConfig, maxVolumeParticipationPct: 10 },
      strategy,
    );
    expect(fullFill.trades[0]!.filledPct).toBeCloseTo(1, 8);
    expect(partialFill.trades[0]!.filledPct).toBeCloseTo(0.004, 8);

    const fullSimulation = runMonteCarlo(fullFill, { simulations: 100, sampleSize: 1, seed: 7 });
    const partialSimulation = runMonteCarlo(partialFill, { simulations: 100, sampleSize: 1, seed: 7 });
    expect(fullSimulation.endingEquity.median).toBeCloseTo(10_100, 6);
    expect(partialSimulation.endingEquity.median).toBeCloseTo(10_000.4, 6);
  });
});

describe("volume availability defaults", () => {
  it("does not block an entry on a zero-volume bar unless volume participation is explicitly enforced", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 12]);
    bars[2] = { ...bars[2]!, open: 9, close: 8, high: 9.2, low: 7.8 };
    bars[3] = { ...bars[3]!, open: 7.5, close: 9.5, high: 9.7, low: 7.3 };
    bars[4] = { ...bars[4]!, volume: 0 };

    const withoutVolumeCap = runBacktest(bars, config, candleEngulfingStrategy);
    const withVolumeCap = runBacktest(
      bars,
      { ...config, maxVolumeParticipationPct: 10 },
      candleEngulfingStrategy,
    );

    expect(withoutVolumeCap.totalTrades).toBe(1);
    expect(withVolumeCap.totalTrades).toBe(0);
  });
});
