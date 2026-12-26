import type { DrawingLine } from "../../../pages/trading/constants";

/** Which zone of a long/short box the market has lit, and whether that is final. */
export interface PositionOutcome {
  side: "gain" | "loss";
  /** True once the target or the stop was reached. */
  done: boolean;
}

interface Bar {
  time: unknown;
  high?: number;
  low?: number;
  close?: number;
}

/**
 * Plays the candles inside the box against it: nothing until price comes to
 * the entry, then the side the close is on, until the target or stop is
 * touched. A candle reaching both counts as stopped, since its path is unknown.
 */
export function positionOutcome(d: DrawingLine, bars: readonly Bar[], intervalSec: number): PositionOutcome | null {
  const { time, time2, targetPrice, stopPrice, price: entry } = d;
  if (time == null || time2 == null || targetPrice == null || stopPrice == null) return null;
  const up = d.side === "short" ? -1 : 1;
  const from = Math.min(time, time2);
  const to = Math.max(time, time2);

  // The first bar that is still open at the left edge.
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((bars[mid]!.time as number) + intervalSec <= from) lo = mid + 1;
    else hi = mid;
  }

  let result: PositionOutcome | null = null;
  for (let i = lo; i < bars.length && (bars[i]!.time as number) <= to; i++) {
    const { high, low, close } = bars[i]!;
    if (high === undefined || low === undefined || close === undefined) continue;
    const entering = result === null;
    if (entering && (low > entry || high < entry)) continue;
    const best = up > 0 ? high : low;
    const worst = up > 0 ? low : high;
    if ((worst - stopPrice) * up <= 0) return { side: "loss", done: true };
    // On the entry candle the high may have come before the fill; trust only its close.
    if (((entering ? close : best) - targetPrice) * up >= 0) return { side: "gain", done: true };
    result = { side: (close - entry) * up >= 0 ? "gain" : "loss", done: false };
  }
  return result;
}
