import { describe, expect, it } from "vitest";
import { fingerprintCandles, runBacktest } from "./engine.ts";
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
