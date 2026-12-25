import { describe, expect, it } from "vitest";
import { nextBarTime } from "../../adapter/intervals.ts";
import { baseInterval, combine, withCustomIntervals } from "./custom-intervals.ts";
import type { MarketSource, StreamEvent, Subscription } from "./source.ts";

const M = 60_000;
const bar = (min: number, o: number, h: number, l: number, c: number) => ({ time: min * M, open: o, high: h, low: l, close: c, volume: 1 });

describe("custom timeframes", () => {
  it("picks the longest native interval that fits", () => {
    expect([baseInterval("45m"), baseInterval("3h"), baseInterval("2m"), baseInterval("15m")]).toEqual(["15m", "1h", "1m", null]);
  });

  it("combines base bars and restarts at midnight", () => {
    expect(combine([bar(0, 10, 12, 9, 11), bar(15, 11, 15, 8, 14), bar(45, 14, 14, 13, 13)], "45m")).toEqual([
      { time: 0, open: 10, high: 15, low: 8, close: 14, volume: 2 },
      { time: 45 * M, open: 14, high: 14, low: 13, close: 13, volume: 1 },
    ]);
    expect(nextBarTime(21 * 60 * M, "7h")).toBe(24 * 60 * M);
  });

  it("builds the live bar from history plus the base stream", async () => {
    let push = (_: StreamEvent) => {};
    let wanted: Subscription | undefined;
    const source = {
      candles: async () => [bar(0, 10, 12, 9, 11)],
      connect: (onEvent: (e: StreamEvent) => void) => (push = onEvent),
      want: (s: Subscription) => (wanted = s),
    } as unknown as MarketSource;
    const made = withCustomIntervals(source, () => 16 * M);
    const bars: unknown[] = [];
    made.connect((e) => e.type === "kline" && e.timeframe === "45m" && bars.push(e.bar), () => {});
    made.want({ quotes: [], trades: [], candles: [{ symbol: "X", timeframe: "45m" }] });
    expect(wanted?.candles).toEqual([{ symbol: "X", timeframe: "15m" }]);
    await made.candles({ symbol: "X", timeframe: "45m" });
    push({ type: "kline", symbol: "X", timeframe: "15m", bar: bar(15, 11, 13, 11, 13) });
    expect(bars).toEqual([{ time: 0, open: 10, high: 13, low: 9, close: 13, volume: 2 }]);
  });
});
