import { describe, expect, it } from "vitest";
import type { IChartApi } from "lightweight-charts";
import { registerChartSync } from "./chart-sync.ts";

function makeChart(initialRange: { from: number; to: number }) {
  let range: { from: number; to: number } | null = initialRange;
  let listener: (() => void) | undefined;
  let onSetRange: (() => void) | undefined;

  const scale = {
    getVisibleRange: () => range,
    setVisibleRange: (next: { from: number; to: number }) => {
      range = next;
      onSetRange?.();
    },
    subscribeVisibleTimeRangeChange: (callback: () => void) => {
      listener = callback;
    },
    unsubscribeVisibleTimeRangeChange: (callback: () => void) => {
      if (listener === callback) listener = undefined;
    },
  };

  return {
    api: { timeScale: () => scale } as unknown as IChartApi,
    trigger: () => listener?.(),
    setOnSetRange: (callback: () => void) => {
      onSetRange = callback;
    },
    getRange: () => range,
  };
}

describe("registerChartSync", () => {
  it("synchronizes visible ranges only among charts in the same group", () => {
    const first = makeChart({ from: 1, to: 2 });
    const peer = makeChart({ from: 10, to: 20 });
    const unrelated = makeChart({ from: 100, to: 200 });
    const cleanups = [
      registerChartSync(first.api, "workspace-a"),
      registerChartSync(peer.api, "workspace-a"),
      registerChartSync(unrelated.api, "workspace-b"),
    ];

    first.trigger();

    expect(peer.getRange()).toEqual({ from: 1, to: 2 });
    expect(unrelated.getRange()).toEqual({ from: 100, to: 200 });
    cleanups.forEach((cleanup) => cleanup());
  });

  it("does not let one workspace suppress updates in another workspace", () => {
    const firstA = makeChart({ from: 1, to: 2 });
    const peerA = makeChart({ from: 10, to: 20 });
    const firstB = makeChart({ from: 30, to: 40 });
    const peerB = makeChart({ from: 50, to: 60 });
    const cleanups = [
      registerChartSync(firstA.api, "workspace-a"),
      registerChartSync(peerA.api, "workspace-a"),
      registerChartSync(firstB.api, "workspace-b"),
      registerChartSync(peerB.api, "workspace-b"),
    ];

    // Simulate a range event in workspace B while workspace A is propagating.
    peerA.setOnSetRange(() => firstB.trigger());
    firstA.trigger();

    expect(peerB.getRange()).toEqual({ from: 30, to: 40 });
    cleanups.forEach((cleanup) => cleanup());
  });

  it("makes cleanup idempotent and stops synchronizing removed charts", () => {
    const first = makeChart({ from: 1, to: 2 });
    const peer = makeChart({ from: 10, to: 20 });
    const cleanupFirst = registerChartSync(first.api, "workspace-a");
    registerChartSync(peer.api, "workspace-a");

    cleanupFirst();
    cleanupFirst();
    first.trigger();

    expect(peer.getRange()).toEqual({ from: 10, to: 20 });
  });
});
