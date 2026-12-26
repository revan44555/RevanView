import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { intervalMs, nextBarTime } from "../../adapter/intervals.ts";
import type { Candle } from "../../services/schemas.ts";

export const BAR_SPEEDS = [0.2, 0.5, 1, 3, 5, 10] as const;
const NONE: Candle[] = [];

/** Practice position: positive quantity is long, negative is short. */
export interface ReplayPosition { quantity: number; entry: number }

interface State {
  symbol: string;
  mode: "off" | "pick" | "on";
  /** The moment replay stands at (unix seconds): every bar closed by then is shown. */
  end: number;
  playing: boolean;
  position: ReplayPosition | null;
  realized: number;
}

export type ReplayLoad = (timeframe: string, fromMs: number, toMs: number) => Promise<Candle[]>;

/** Bars fetched on each side of the replay moment when the chart's own don't reach it. */
const WINDOW = 1000;

const closeOf = (bar: Candle, timeframe: string): number => nextBarTime(bar.time * 1000, timeframe) / 1000;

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
 * reveal one bar at a time. Changing the timeframe keeps the replay at the same
 * moment, so one can look closer and step in smaller bars. Orders placed during
 * replay are practice only: they fill at the last visible close and never reach
 * the account.
 */
export function useBarReplay(candles: Candle[], { symbol, timeframe, contractSize = 1, load }: {
  symbol: string;
  timeframe: string;
  contractSize?: number;
  load?: ReplayLoad;
}) {
  const idle: State = { symbol, mode: "off", end: 0, playing: false, position: null, realized: 0 };
  const [stored, setState] = useState<State>(idle);
  const aimed = useRef<number | null>(null);
  const [speed, setSpeed] = useState<number>(1);
  const [quantity, setQuantity] = useState<number>(0.1);
  // A session belongs to one symbol; switching it drops the session.
  const state = stored.symbol === symbol ? stored : idle;
  const on = state.mode === "on";
  const step_ms = intervalMs(timeframe);

  // Bars around the replay moment, for when the chart's latest ones start later.
  const [loaded, setLoaded] = useState<{ view: string; bars: Candle[]; to: number; more: boolean } | null>(null);
  const view = `${symbol}:${timeframe}`;
  const own = loaded?.view === view ? loaded : null;
  const covered = candles.length > 0 && candles[0]!.time < state.end;
  const needed = on && load != null && (own ? own.more && state.end >= own.to : !covered);
  useEffect(() => {
    if (!needed) return;
    let live = true;
    const from = state.end * 1000 - WINDOW * step_ms;
    const to = state.end * 1000 + WINDOW * step_ms;
    void load!(timeframe, from, to).then((bars) => live && setLoaded({ view, bars, to: to / 1000, more: to < Date.now() }));
    return () => {
      live = false;
    };
  }, [needed, view, timeframe, step_ms, state.end, load]);
  const bars = own ? own.bars : covered || !load ? candles : NONE;

  // A higher timeframe can stand mid-bar; that bar is rebuilt from smaller ones so nothing later leaks in.
  const forming = on ? bars.find((c) => c.time < state.end && closeOf(c, timeframe) > state.end) : undefined;
  const [part, setPart] = useState<{ key: string; bar: Candle } | null>(null);
  const partKey = forming ? `${view}:${forming.time}:${state.end}` : "";
  const partFrom = forming?.time;
  useEffect(() => {
    if (!partKey || !load || partFrom == null) return;
    let live = true;
    const minutes = (state.end - partFrom) / 60;
    const fine = minutes <= 1500 ? "1m" : minutes <= 90_000 ? "1h" : "1d";
    void load(fine, partFrom * 1000, state.end * 1000).then((pieces) => {
      const inside = pieces.filter((p) => p.time >= partFrom && p.time < state.end);
      if (!live || !inside.length) return;
      setPart({
        key: partKey,
        bar: {
          time: partFrom,
          open: inside[0]!.open,
          high: Math.max(...inside.map((p) => p.high)),
          low: Math.min(...inside.map((p) => p.low)),
          close: inside[inside.length - 1]!.close,
          volume: inside.reduce((sum, p) => sum + (p.volume ?? 0), 0),
        },
      });
    });
    return () => {
      live = false;
    };
  }, [partKey, partFrom, state.end, load]);

  const visible = useMemo(() => {
    if (!on) return null;
    const closed = bars.filter((c) => closeOf(c, timeframe) <= state.end);
    return part && part.key === partKey ? [...closed, part.bar] : closed;
  }, [on, bars, timeframe, state.end, part, partKey]);
  const next = on ? bars.find((c) => closeOf(c, timeframe) > state.end) : undefined;
  const atEnd = on && bars.length > 0 && !next && !needed;

  const price = visible?.[visible.length - 1]?.close;
  const openPnl = state.position && price != null ? (price - state.position.entry) * state.position.quantity * contractSize : 0;

  const fill = (delta: number) => setState((s) => {
    if (price == null || delta === 0) return s;
    const result = fillReplayOrder(s.position, delta, price, contractSize);
    return { ...s, position: result.position, realized: s.realized + result.realized };
  });

  const step = useCallback(() => {
    setState((s) => {
      const bar = bars.find((c) => closeOf(c, timeframe) > s.end);
      return bar ? { ...s, end: closeOf(bar, timeframe) } : s;
    });
  }, [bars, timeframe]);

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
    position: on ? state.position : null,
    pnl: state.realized + openPnl,
    openPnl,
    quantity,
    setQuantity,
    buy: () => fill(quantity),
    sell: () => fill(-quantity),
    closePosition: () => fill(-(state.position?.quantity ?? 0)),
    start: () => {
      aimed.current = null;
      setState({ ...idle, mode: "pick" });
    },
    /** The bar under the selection line, and starting from it. */
    aim: (time: number) => {
      aimed.current = time;
    },
    confirm: () => {
      const time = aimed.current;
      if (time !== null) setState({ ...idle, mode: "on", end: nextBarTime(time * 1000, timeframe) / 1000 });
    },
    /** `time` is the open of a bar on the current timeframe. */
    pick: (time: number) => setState({ ...idle, mode: "on", end: nextBarTime(time * 1000, timeframe) / 1000 }),
    toggle: () => setState((s) => ({ ...s, playing: !s.playing })),
    step,
    stop: () => {
      setLoaded(null);
      setState(idle);
    },
  };
}

export type BarReplay = ReturnType<typeof useBarReplay>;
