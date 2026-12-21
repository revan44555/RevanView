import { describe, expect, it, vi } from "vitest";
import type { CandlestickData, Time } from "lightweight-charts";
import { BandsIndicator } from "./bands-indicator.ts";

function candle(time: number, close: number): CandlestickData<Time> {
  return {
    time: time as Time,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
  };
}

function makeIndicator(rows: CandlestickData<Time>[]) {
  const indicator = new BandsIndicator();
  Object.defineProperty(indicator, "series", {
    configurable: true,
    get: () => ({ data: () => rows }),
  });
  return indicator;
}

describe("BandsIndicator incremental updates", () => {
  it("updates the current candle band without recalculating historical bands", () => {
    const rows = [candle(100, 10), candle(200, 20)];
    const indicator = makeIndicator(rows);
    indicator.dataUpdated("full");
    const calculate = vi.spyOn(indicator, "calculateBands");

    rows[1] = candle(200, 25);
    indicator.dataUpdated("update");

    expect(calculate).not.toHaveBeenCalled();
    expect(indicator._bandsData).toHaveLength(2);
    expect(indicator._bandsData[0]).toEqual({ time: 100, upper: 11, lower: 9 });
    expect(indicator._bandsData[1]?.time).toBe(200);
    expect(indicator._bandsData[1]?.upper).toBeCloseTo(27.5);
    expect(indicator._bandsData[1]?.lower).toBeCloseTo(22.5);
    expect(indicator._bandsData).toHaveLength(2);
  });

  it("appends a new bar and extends the time index without rebuilding history", () => {
    const rows = [candle(100, 10), candle(200, 20)];
    const indicator = makeIndicator(rows);
    indicator.dataUpdated("full");
    const calculate = vi.spyOn(indicator, "calculateBands");

    rows.push(candle(300, 30));
    indicator.dataUpdated("update");

    expect(calculate).not.toHaveBeenCalled();
    expect(indicator._bandsData).toHaveLength(3);
    expect(indicator._bandsData[2]).toEqual({ time: 300, upper: 33, lower: 27 });
    expect(
      (indicator as unknown as { _timeIndices: { findClosestIndex: (time: number, direction: "left" | "right") => number } })
        ._timeIndices.findClosestIndex(300, "left"),
    ).toBe(2);
  });

  it("rebuilds all derived data after a full historical replacement", () => {
    const rows = [candle(100, 10), candle(200, 20)];
    const indicator = makeIndicator(rows);
    indicator.dataUpdated("full");
    rows.splice(0, rows.length, candle(400, 40));

    indicator.dataUpdated("full");

    expect(indicator._bandsData).toEqual([{ time: 400, upper: 44, lower: 36 }]);
    expect(
      (indicator as unknown as { _timeIndices: { findClosestIndex: (time: number, direction: "left" | "right") => number } })
        ._timeIndices.findClosestIndex(400, "left"),
    ).toBe(0);
  });
});
