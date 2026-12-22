import { useCallback, useEffect, useMemo, useState } from "react";
import type { Candle } from "../../services/schemas.ts";

export const BAR_SPEEDS = [0.5, 1, 3, 10] as const;

interface State { view: string; mode: "off" | "pick" | "on"; cursor: number; playing: boolean }

/**
 * TradingView-style bar replay: pick a bar, hide everything after it, then
 * reveal one bar at a time on the same timeframe.
 */
export function useBarReplay(candles: Candle[], view: string) {
  const idle: State = { view, mode: "off", cursor: 0, playing: false };
  const [stored, setState] = useState<State>(idle);
  const [speed, setSpeed] = useState<number>(1);
  // A session belongs to one symbol and timeframe; switching either drops it.
  const state = stored.view === view ? stored : idle;

  const visible = useMemo(
    () => (state.mode === "on" ? candles.filter((c) => c.time <= state.cursor) : null),
    [candles, state.mode, state.cursor],
  );
  const atEnd = state.mode === "on" && state.cursor >= (candles[candles.length - 1]?.time ?? 0);

  const step = useCallback(() => {
    setState((s) => {
      const next = candles.find((c) => c.time > s.cursor);
      return next ? { ...s, cursor: next.time } : { ...s, playing: false };
    });
  }, [candles]);

  useEffect(() => {
    if (!state.playing || atEnd) return;
    const id = setInterval(step, 1000 / speed);
    return () => clearInterval(id);
  }, [state.playing, atEnd, speed, step]);

  return {
    mode: state.mode,
    playing: state.playing && !atEnd,
    atEnd,
    speed,
    setSpeed,
    candles: visible,
    start: () => setState({ view, mode: "pick", cursor: 0, playing: false }),
    pick: (time: number) => setState({ view, mode: "on", cursor: time, playing: false }),
    toggle: () => setState((s) => ({ ...s, playing: !s.playing })),
    step,
    stop: () => setState(idle),
  };
}

export type BarReplay = ReturnType<typeof useBarReplay>;
