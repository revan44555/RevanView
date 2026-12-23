import { describe, expect, it } from "vitest";
import type { Time } from "lightweight-charts";
import { heikinAshi } from "./chart-style.ts";

describe("heikinAshi", () => {
  it("averages each bar with the one before it", () => {
    const [a, b] = heikinAshi([
      { time: 1 as Time, open: 10, high: 14, low: 8, close: 12 },
      { time: 2 as Time, open: 12, high: 20, low: 12, close: 16 },
    ]);
    expect(a).toEqual({ time: 1, open: 11, high: 14, low: 8, close: 11 });
    expect(b).toEqual({ time: 2, open: 11, high: 20, low: 11, close: 15 });
  });
});
