import { describe, expect, it, vi } from "vitest";
import { nextBarTime } from "../../adapter/intervals.ts";
import { barCountdown } from "../../pages/trading/last-price.ts";
import { liveBars } from "./live-bars.ts";

const bar = { time: 60_000, open: 10, high: 11, low: 9, close: 10, volume: 1 };

describe("live candle", () => {
  it("moves with each trade and is not pulled back by an older frame", () => {
    vi.useFakeTimers();
    const sent: number[][] = [];
    const feed = liveBars(({ bar: b }) => sent.push([b.close, b.high, b.low]));
    feed({ type: "kline", symbol: "BTCUSDT", timeframe: "1m", bar, at: 60_100 });
    feed({ type: "trade", symbol: "BTCUSDT", price: 12, time: 60_200 });
    feed({ type: "kline", symbol: "BTCUSDT", timeframe: "1m", bar, at: 60_150 });
    vi.advanceTimersByTime(100);
    expect(sent.at(-1)).toEqual([12, 12, 9]);
    feed({ type: "kline", symbol: "BTCUSDT", timeframe: "1m", bar: { ...bar, close: 8, low: 8 }, at: 60_300 });
    vi.advanceTimersByTime(100);
    expect(sent.at(-1)).toEqual([8, 11, 8]);
    vi.useRealTimers();
  });

  it("counts down to the exchange's next open, months included", () => {
    expect(nextBarTime(Date.UTC(2027, 0, 1), "1M")).toBe(Date.UTC(2027, 1, 1));
    expect(barCountdown(60, "1m", 90_000)).toBe("0:30");
    expect(barCountdown(0, "4h", 3_600_000)).toBe("3:00:00");
    expect(barCountdown(0, "1w", 0)).toBe("7g 0s");
  });
});
