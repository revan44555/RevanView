import { useCallback, useEffect, useMemo, useState } from "react";
import type { Candle } from "../../services/schemas.ts";

export const BAR_SPEEDS = [0.5, 1, 3, 10] as const;

/** Practice position: positive quantity is long, negative is short. */
export interface ReplayPosition { quantity: number; entry: number }

interface State {
  view: string;
  mode: "off" | "pick" | "on";
  cursor: number;
  playing: boolean;
  position: ReplayPosition | null;
  realized: number;
}

export const REPLAY_QUANTITIES = [0.01, 0.05, 0.1, 0.5, 1, 5, 10, 100, 1000] as const;

/** Netting fill: adds to the position, or closes it first and flips with what is left. */
export function fillReplayOrder(position: ReplayPosition | null, delta: number, price: number, contractSize: number) {
  const held = position?.quantity ?? 0;
  const quantity = Number((held + delta).toFixed(8));
  if (!position || Math.sign(held) === Math.sign(delta)) {
    const entry = ((position?.entry ?? 0) * Math.abs(held) + price * Math.abs(delta)) / Math.abs(quantity);
    return { position: { quantity, entry }, realized: 0 };
  }
  const closed = Math.min(Math.abs(held), Math.abs(delta));
  const realized = (price - position.entry) * Math.sign(held) * closed * contractSize;
  if (quantity === 0) return { position: null, realized };
  return { position: { quantity, entry: Math.sign(quantity) === Math.sign(held) ? position.entry : price }, realized };
}

/**
 * TradingView-style bar replay: pick a bar, hide everything after it, then
 * reveal one bar at a time on the same timeframe. Orders placed during replay
 * are practice only: they fill at the last visible close and never reach the account.
 */
export function useBarReplay(candles: Candle[], view: string, contractSize = 1) {
  const idle: State = { view, mode: "off", cursor: 0, playing: false, position: null, realized: 0 };
  const [stored, setState] = useState<State>(idle);
  const [speed, setSpeed] = useState<number>(1);
  const [quantity, setQuantity] = useState<number>(0.1);
  // A session belongs to one symbol and timeframe; switching either drops it.
  const state = stored.view === view ? stored : idle;

  const visible = useMemo(
    () => (state.mode === "on" ? candles.filter((c) => c.time <= state.cursor) : null),
    [candles, state.mode, state.cursor],
  );
  const atEnd = state.mode === "on" && state.cursor >= (candles[candles.length - 1]?.time ?? 0);

  const price = visible?.[visible.length - 1]?.close;
  const openPnl = state.position && price != null ? (price - state.position.entry) * state.position.quantity * contractSize : 0;

  const fill = (delta: number) => setState((s) => {
    if (price == null || delta === 0) return s;
    const result = fillReplayOrder(s.position, delta, price, contractSize);
    return { ...s, position: result.position, realized: s.realized + result.realized };
  });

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
    position: state.mode === "on" ? state.position : null,
    pnl: state.realized + openPnl,
    openPnl,
    quantity,
    setQuantity,
    buy: () => fill(quantity),
    sell: () => fill(-quantity),
    closePosition: () => fill(-(state.position?.quantity ?? 0)),
    start: () => setState({ ...idle, mode: "pick" }),
    pick: (time: number) => setState({ ...idle, mode: "on", cursor: time }),
    toggle: () => setState((s) => ({ ...s, playing: !s.playing })),
    step,
    stop: () => setState(idle),
  };
}

export type BarReplay = ReturnType<typeof useBarReplay>;
