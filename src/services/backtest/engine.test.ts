import { describe, expect, it } from "vitest";
import { fingerprintCandles, runSmaBacktest } from "./engine.ts";
import type { Candle } from "../schemas.ts";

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
  fastPeriod: 2,
  slowPeriod: 3,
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

describe("runSmaBacktest", () => {
  it("executes a close-confirmed crossover at the following candle open", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 12, 11, 10, 9, 8, 9, 10, 11, 12]);
    const result = runSmaBacktest(bars, config);
    expect(result.totalTrades).toBeGreaterThan(0);
    expect(result.trades[0]!.entryTime).toBe(6);
    expect(result.trades[0]!.entryPrice).toBe(11);
  });

  it("reverses on opposite crossovers when shorting is enabled", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 12, 11, 10, 9, 8, 9, 10, 11, 12]);
    const result = runSmaBacktest(bars, { ...config, allowShort: true });
    expect(result.trades.slice(0, 3).map((trade) => trade.side)).toEqual(["LONG", "SHORT", "LONG"]);
    expect(result.trades[0]!.exitReason).toBe("SIGNAL");
    expect(result.trades[1]!.exitReason).toBe("SIGNAL");
  });

  it("includes entry and exit commissions in net P&L", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 12, 11, 10, 9, 8, 9, 10, 11, 12]);
    const result = runSmaBacktest(bars, config);
    for (const trade of result.trades) {
      expect(trade.fees).toBeGreaterThan(0);
      expect(trade.netPnl).toBeCloseTo(trade.grossPnl - trade.fees, 8);
    }
  });

  it("fills a stop at the adverse open when the market gaps through it", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 11]);
    bars[6]!.open = 10;
    bars[6]!.high = 12;
    bars[6]!.low = 9.5;
    const result = runSmaBacktest(bars, { ...config, stopLossPct: 0.05, feeRate: 0, slippageBps: 0 });
    expect(result.trades[0]!.entryPrice).toBe(11);
    expect(result.trades[0]!.exitReason).toBe("STOP_LOSS");
    expect(result.trades[0]!.exitPrice).toBe(10);
  });

  it("measures adverse intrabar equity for maximum drawdown", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 12]);
    bars[6]!.high = 12.5;
    bars[6]!.low = 8;
    const result = runSmaBacktest(bars, { ...config, feeRate: 0, slippageBps: 0 });
    expect(result.maxDrawdown).toBeGreaterThan(0.1);
  });

  it("uses the conservative stop-first rule when stop and target hit in one candle", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 11]);
    bars[6]!.high = 12;
    bars[6]!.low = 9;
    const result = runSmaBacktest(bars, {
      ...config, feeRate: 0, slippageBps: 0, stopLossPct: 0.05, takeProfitPct: 0.05,
    });
    expect(result.trades[0]!.exitReason).toBe("STOP_LOSS");
  });


  it("runs an EMA crossover using signals calculated by the backtest engine", () => {
    const bars = candles([10, 9, 8, 9, 10, 11, 12, 11, 10, 9, 8, 9, 10, 11, 12]);
    const result = runSmaBacktest(bars, { ...config, strategy: "EMA_CROSSOVER" });
    expect(result.totalTrades).toBeGreaterThan(0);
    expect(result.trades[0]!.entryTime).toBeGreaterThan(0);
  });

  it("runs RSI mean reversion and validates its thresholds", () => {
    const bars = candles([100, 99, 98, 97, 96, 95, 94, 95, 96, 97, 98, 99, 100, 101]);
    const result = runSmaBacktest(bars, {
      ...config, strategy: "RSI_MEAN_REVERSION", rsiPeriod: 3, rsiOversold: 30, rsiOverbought: 70,
    });
    expect(result.totalTrades).toBeGreaterThan(0);
    expect(result.trades[0]!.side).toBe("LONG");
    expect(() => runSmaBacktest(bars, {
      ...config, strategy: "RSI_MEAN_REVERSION", rsiPeriod: 3, rsiOversold: 80, rsiOverbought: 70,
    })).toThrow(/RSI requires/);
  });

  it("rejects inconsistent OHLC ranges", () => {
    const bars = candles([10, 9, 8, 9, 10, 11]);
    bars[3]!.high = 8;
    expect(() => runSmaBacktest(bars, config)).toThrow(/valid OHLC/);
  });

  it("rejects unsorted or malformed OHLC input", () => {
    const bars = candles([10, 9, 8, 9, 10, 11]);
    bars[2]!.time = bars[1]!.time;
    expect(() => runSmaBacktest(bars, config)).toThrow(/strictly increasing/);
  });

  it("reports finite drawdown and closes an open position at the end of data", () => {
    const result = runSmaBacktest(candles([10, 9, 8, 9, 10, 11, 12]), config);
    expect(result.trades.at(-1)?.exitReason).toBe("END_OF_DATA");
    expect(Number.isFinite(result.maxDrawdown)).toBe(true);
    expect(result.finalEquity).toBeGreaterThan(0);
  });
});
