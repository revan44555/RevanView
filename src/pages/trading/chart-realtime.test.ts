import { describe, expect, it, vi } from "vitest";
import type { ISeriesApi, Time } from "lightweight-charts";
import { CHART_COLORS } from "./constants.ts";
import {
  applyServerCandle,
  applyTick,
  reapplyLive,
  type OhlcvLegend,
  type RtCtx,
} from "./chart-realtime.ts";

function makeContext(initial = {
  time: 1_700_000_040 as Time,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
}) {
  const series = { update: vi.fn() } as unknown as ISeriesApi<"Candlestick">;
  const volume = { update: vi.fn() } as unknown as ISeriesApi<"Histogram">;
  const ctx: RtCtx = {
    series,
    volume,
    lastCandle: { current: initial },
    liveCandleTs: { current: 0 },
    legendVol: { current: 12 },
    gapAt: { current: Date.now() },
    bidLine: { current: null },
    askLine: { current: null },
    midLine: { current: null },
    colors: CHART_COLORS.dark,
    timeframe: "1m",
    symbol: "BTCUSDT",
    qc: { invalidateQueries: vi.fn() } as unknown as RtCtx["qc"],
    setLegend: vi.fn() as unknown as RtCtx["setLegend"],
  };
  return { ctx, series, volume };
}

describe("chart realtime updates", () => {
  it("applies authoritative server OHLCV and advances the timestamp guard", () => {
    const { ctx, series, volume } = makeContext();
    const live = {
      open: 101,
      high: 104,
      low: 100,
      close: 103,
      volume: 25,
      timestamp: 1_700_000_065_000,
    };

    applyServerCandle(live, ctx);

    expect(series.update).toHaveBeenCalledWith({
      time: 1_700_000_065 as Time,
      open: 101,
      high: 104,
      low: 100,
      close: 103,
    });
    expect(volume.update).toHaveBeenCalledWith({
      time: 1_700_000_065 as Time,
      value: 25,
      color: CHART_COLORS.dark.volumeUp,
    });
    expect(ctx.liveCandleTs.current).toBe(live.timestamp);
    expect(ctx.lastCandle.current?.close).toBe(103);
    expect(ctx.setLegend).toHaveBeenCalledWith({
      o: 101,
      h: 104,
      l: 100,
      c: 103,
      v: 25,
      change: ((103 - 101) / 101) * 100,
    });
  });

  it("ignores stale server candles without mutating chart refs or UI", () => {
    const { ctx, series, volume } = makeContext();
    const original = ctx.lastCandle.current;
    ctx.liveCandleTs.current = 1_700_000_040_000;

    applyServerCandle({
      open: 98,
      high: 99,
      low: 97,
      close: 98,
      volume: 7,
      timestamp: 1_700_000_030_000,
    }, ctx);

    expect(series.update).not.toHaveBeenCalled();
    expect(volume.update).not.toHaveBeenCalled();
    expect(ctx.lastCandle.current).toBe(original);
    expect(ctx.liveCandleTs.current).toBe(1_700_000_040_000);
    expect(ctx.setLegend).not.toHaveBeenCalled();
  });

  it("ignores an older reapply event within the current candle", () => {
    const { ctx, series } = makeContext();
    const original = ctx.lastCandle.current;
    ctx.liveCandleTs.current = 1_700_000_040_500;

    reapplyLive({
      open: 100,
      high: 102,
      low: 99,
      close: 101,
      volume: 15,
      timestamp: 1_700_000_040_400,
    }, ctx);

    expect(series.update).not.toHaveBeenCalled();
    expect(ctx.lastCandle.current).toBe(original);
    expect(ctx.liveCandleTs.current).toBe(1_700_000_040_500);
  });

  it("ignores stale buffered live data within the current candle", async () => {
    const { ctx, series } = makeContext();
    const original = ctx.lastCandle.current;
    ctx.liveCandleTs.current = 1_700_000_040_500;
    const { replayBufferedLive } = await import("./chart-realtime.ts");

    replayBufferedLive({
      open: 100,
      high: 102,
      low: 99,
      close: 101,
      volume: 15,
      timestamp: 1_700_000_040_400,
    }, [{ time: 1_700_000_040 as Time, open: 100, high: 101, low: 99, close: 100 }], ctx);

    expect(series.update).not.toHaveBeenCalled();
    expect(ctx.lastCandle.current).toBe(original);
    expect(ctx.liveCandleTs.current).toBe(1_700_000_040_500);
  });

  it("ignores ticks older than the latest authoritative server candle", () => {
    const { ctx, series, volume } = makeContext();
    ctx.liveCandleTs.current = 1_700_000_060_000;

    applyTick({ bid: 101, ask: 103, timestamp: 1_700_000_059_000 }, ctx);

    expect(series.update).not.toHaveBeenCalled();
    expect(volume.update).not.toHaveBeenCalled();
    expect(ctx.setLegend).not.toHaveBeenCalled();
  });

  it("smooths ticks into the current candle without losing its volume", () => {
    const { ctx, series, volume } = makeContext();
    ctx.liveCandleTs.current = 1_700_000_060_000;

    applyTick({ bid: 101, ask: 103, timestamp: 1_700_000_065_000 }, ctx);

    expect(series.update).toHaveBeenCalledWith({
      time: 1_700_000_040 as Time,
      open: 100,
      high: 102,
      low: 99,
      close: 102,
    });
    expect(volume.update).toHaveBeenCalledWith({
      time: 1_700_000_040 as Time,
      value: 12,
      color: CHART_COLORS.dark.volumeUp,
    });
    const updateLegend = vi.mocked(ctx.setLegend).mock.calls[0]?.[0];
    expect(typeof updateLegend).toBe("function");
    const legend = (updateLegend as (previous: OhlcvLegend | null) => OhlcvLegend)({
      o: 100, h: 101, l: 99, c: 100, v: 12, change: 0,
    });
    expect(legend).toMatchObject({ o: 100, h: 102, l: 99, c: 102, v: 12 });
  });

  it("starts a new bucket from the previous close and resets its volume", () => {
    const { ctx, series, volume } = makeContext();
    ctx.liveCandleTs.current = 1_700_000_060_000;

    applyTick({ bid: 104, ask: 106, timestamp: 1_700_000_105_000 }, ctx);

    expect(series.update).toHaveBeenCalledWith({
      time: 1_700_000_100 as Time,
      open: 100,
      high: 105,
      low: 100,
      close: 105,
    });
    expect(volume.update).toHaveBeenCalledWith({
      time: 1_700_000_100 as Time,
      value: 0,
      color: CHART_COLORS.dark.volumeUp,
    });
    expect(ctx.legendVol.current).toBe(0);
  });
  it("keeps the volume ref unchanged when a new-bucket volume update is rejected", () => {
    const { ctx, series, volume } = makeContext();
    vi.mocked(volume.update).mockImplementation(() => {
      throw new Error("volume chart rejected update");
    });

    applyTick({ bid: 104, ask: 106, timestamp: 1_700_000_105_000 }, ctx);

    expect(series.update).toHaveBeenCalled();
    expect(ctx.legendVol.current).toBe(12);
    expect(ctx.setLegend).toHaveBeenCalled();
  });

  it("keeps the volume ref unchanged when a server volume update is rejected", () => {
    const { ctx, volume } = makeContext();
    vi.mocked(volume.update).mockImplementation(() => {
      throw new Error("volume chart rejected update");
    });

    applyServerCandle({
      open: 101,
      high: 104,
      low: 100,
      close: 103,
      volume: 25,
      timestamp: 1_700_000_065_000,
    }, ctx);

    expect(ctx.legendVol.current).toBe(12);
  });

  it("keeps refs, volume, and legend unchanged when a tick update is rejected", () => {
    const { ctx, series, volume } = makeContext();
    const original = ctx.lastCandle.current;
    vi.mocked(series.update).mockImplementation(() => {
      throw new Error("chart rejected update");
    });

    applyTick({ bid: 101, ask: 103, timestamp: 1_700_000_065_000 }, ctx);

    expect(ctx.lastCandle.current).toBe(original);
    expect(ctx.legendVol.current).toBe(12);
    expect(volume.update).not.toHaveBeenCalled();
    expect(ctx.setLegend).not.toHaveBeenCalled();
  });

});