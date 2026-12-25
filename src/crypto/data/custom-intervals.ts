/**
 * Timeframes the exchange does not serve (2m, 45m, 3h …), built from the
 * longest one it does that fits into them.
 */
import { bucketStart, intervalMs, isTimeframe } from "../../adapter/intervals.ts";
import type { Kline, MarketSource, StreamEvent } from "./source.ts";

const NATIVE = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"];
/** The most base bars one query can walk through. */
const REACH = 8 * 1500;

/** The exchange interval to build `timeframe` from, or null if it serves it itself. */
export function baseInterval(timeframe: string): string | null {
  if (NATIVE.includes(timeframe) || !isTimeframe(timeframe) || !/[mh]$/.test(timeframe)) return null;
  const ms = intervalMs(timeframe);
  return [...NATIVE].reverse().find((n) => /[mh]$/.test(n) && intervalMs(n) < ms && ms % intervalMs(n) === 0) ?? null;
}

/** Joins base bars, oldest first, into bars of `timeframe`. */
export function combine(bars: readonly Kline[], timeframe: string): Kline[] {
  const out: Kline[] = [];
  for (const bar of bars) {
    const time = bucketStart(bar.time, timeframe);
    const last = out[out.length - 1];
    if (last?.time !== time) out.push({ ...bar, time });
    else {
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
      last.volume += bar.volume;
    }
  }
  return out;
}

export function withCustomIntervals(source: MarketSource, now: () => number = Date.now): MarketSource {
  let custom: Array<{ symbol: string; timeframe: string; base: string }> = [];
  /** The base bars of each custom bar now forming. */
  const forming = new Map<string, { time: number; bars: Map<number, Kline> }>();

  const partsFor = (key: string, time: number) => {
    let entry = forming.get(key);
    if (!entry || entry.time < time) {
      entry = { time, bars: new Map() };
      forming.set(key, entry);
    }
    return entry.time === time ? entry : null;
  };

  return {
    ...source,
    async candles(query) {
      const base = baseInterval(query.timeframe);
      if (!base) return source.candles(query);
      const ms = intervalMs(query.timeframe);
      const end = query.to ?? now();
      const wanted = query.from ?? end - (query.limit ?? 500) * ms;
      const from = bucketStart(Math.max(wanted, end - (REACH - 1) * intervalMs(base)), query.timeframe);
      const raw = await source.candles({ symbol: query.symbol, timeframe: base, from, to: query.to });
      const bars = combine(raw, query.timeframe);
      const last = bars[bars.length - 1];
      if (last && query.to == null) {
        // Seeds the live bar, without undoing anything newer the stream brought.
        const entry = partsFor(`${query.symbol}:${query.timeframe}`, last.time);
        for (const bar of raw) if (entry && bar.time >= last.time && !entry.bars.has(bar.time)) entry.bars.set(bar.time, bar);
      }
      return query.limit ? bars.slice(-query.limit) : bars;
    },

    connect(onEvent, onState) {
      source.connect((event: StreamEvent) => {
        onEvent(event);
        if (event.type !== "kline") return;
        for (const c of custom) {
          if (c.symbol !== event.symbol || c.base !== event.timeframe) continue;
          const time = bucketStart(event.bar.time, c.timeframe);
          const entry = partsFor(`${c.symbol}:${c.timeframe}`, time);
          if (!entry) continue;
          entry.bars.set(event.bar.time, event.bar);
          // Without its first piece the open would be wrong; history will supply it.
          if (!entry.bars.has(time)) continue;
          const [bar] = combine([...entry.bars.values()].sort((a, b) => a.time - b.time), c.timeframe);
          onEvent({ type: "kline", symbol: c.symbol, timeframe: c.timeframe, bar: bar!, at: event.at });
        }
      }, onState);
    },

    want(next) {
      custom = [];
      const candles = new Map<string, { symbol: string; timeframe: string }>();
      for (const { symbol, timeframe } of next.candles) {
        const base = baseInterval(timeframe);
        if (base) custom.push({ symbol, timeframe, base });
        candles.set(`${symbol}:${base ?? timeframe}`, { symbol, timeframe: base ?? timeframe });
      }
      source.want({ ...next, candles: [...candles.values()] });
    },
  };
}
