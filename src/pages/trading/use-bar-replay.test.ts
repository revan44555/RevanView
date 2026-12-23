import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fillReplayOrder, useBarReplay } from "./use-bar-replay.ts";

const candles = [60, 120, 180].map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 0 }));

describe("useBarReplay", () => {
  it("hides bars after the picked one, steps forward and resets on a view change", () => {
    const { result, rerender } = renderHook(({ view }) => useBarReplay(candles, view), { initialProps: { view: "A" } });
    act(() => result.current.start());
    act(() => result.current.pick(60));
    expect(result.current.candles).toHaveLength(1);
    act(() => result.current.step());
    expect(result.current.candles).toHaveLength(2);
    act(() => result.current.step());
    expect(result.current.atEnd).toBe(true);
    rerender({ view: "B" });
    expect(result.current.mode).toBe("off");
    expect(result.current.candles).toBeNull();
  });
});

describe("fillReplayOrder", () => {
  it("averages, partially closes and flips", () => {
    const opened = fillReplayOrder(null, 1, 100, 1);
    expect(fillReplayOrder(opened.position, 1, 110, 1).position).toEqual({ quantity: 2, entry: 105 });
    expect(fillReplayOrder({ quantity: 2, entry: 100 }, -1, 120, 1)).toEqual({ position: { quantity: 1, entry: 100 }, realized: 20 });
    expect(fillReplayOrder({ quantity: -1, entry: 100 }, 3, 90, 1)).toEqual({ position: { quantity: 2, entry: 90 }, realized: 10 });
    expect(fillReplayOrder({ quantity: 0.1, entry: 100 }, -0.1, 90, 1)).toEqual({ position: null, realized: -1 });
  });
});
