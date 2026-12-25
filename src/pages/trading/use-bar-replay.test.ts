import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fillReplayOrder, useBarReplay } from "./use-bar-replay.ts";

const candles = [60, 120, 180].map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 0 }));

describe("useBarReplay", () => {
  it("hides bars after the picked one, steps forward and resets on a symbol change", () => {
    const { result, rerender } = renderHook(({ symbol }) => useBarReplay(candles, { symbol, timeframe: "1m" }), { initialProps: { symbol: "A" } });
    act(() => result.current.start());
    act(() => result.current.pick(60));
    expect(result.current.candles).toHaveLength(1);
    act(() => result.current.step());
    expect(result.current.candles).toHaveLength(2);
    act(() => result.current.step());
    expect(result.current.atEnd).toBe(true);
    rerender({ symbol: "B" });
    expect(result.current.mode).toBe("off");
    expect(result.current.candles).toBeNull();
  });

  it("keeps the same moment on a smaller timeframe and rebuilds a half-done bigger bar", async () => {
    const bar = (time: number, close: number) => ({ time, open: close, high: close, low: close, close, volume: 1 });
    const minutes = Array.from({ length: 10 }, (_, i) => bar(300 + i * 60, i));
    const fives = [bar(0, 1), bar(300, 4), bar(600, 99)];
    const load = async (_tf: string, from: number, to: number) => minutes.filter((c) => c.time * 1000 >= from && c.time * 1000 < to);
    const { result, rerender } = renderHook(
      ({ timeframe }) => useBarReplay(timeframe === "5m" ? fives : minutes, { symbol: "A", timeframe, load }),
      { initialProps: { timeframe: "5m" } },
    );
    act(() => result.current.start());
    act(() => result.current.pick(300));
    expect(result.current.candles?.map((c) => c.time)).toEqual([0, 300]);
    rerender({ timeframe: "1m" });
    await waitFor(() => expect(result.current.candles?.at(-1)?.time).toBe(540));
    act(() => result.current.step());
    rerender({ timeframe: "5m" });
    await waitFor(() => expect(result.current.candles?.at(-1)).toMatchObject({ time: 600, close: 5 }));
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
