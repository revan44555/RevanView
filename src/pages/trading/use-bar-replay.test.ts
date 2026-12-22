import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useBarReplay } from "./use-bar-replay.ts";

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
