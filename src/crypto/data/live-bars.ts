import { nextBarTime } from "../../adapter/intervals.ts";
import type { Kline, StreamEvent } from "./source.ts";

export interface LiveBar {
  symbol: string;
  timeframe: string;
  bar: Kline;
}

const GAP_MS = 80;

/**
 * The forming candle of each charted series. Kline frames come four times a
 * second; trades in between move close, high and low at once, so the candle
 * shows the price as it trades. Sends are spaced to spare the screen.
 */
export function liveBars(send: (live: LiveBar) => void) {
  const series = new Map<string, LiveBar & { tradedAt: number; price: number; sentAt: number; queued: boolean }>();

  const flush = (entry: LiveBar & { sentAt: number; queued: boolean }) => {
    if (entry.queued) return;
    const wait = GAP_MS - (Date.now() - entry.sentAt);
    const run = () => {
      entry.queued = false;
      entry.sentAt = Date.now();
      send({ symbol: entry.symbol, timeframe: entry.timeframe, bar: { ...entry.bar } });
    };
    if (wait <= 0) return run();
    entry.queued = true;
    setTimeout(run, wait);
  };

  const withPrice = (bar: Kline, price: number): Kline => ({ ...bar, close: price, high: Math.max(bar.high, price), low: Math.min(bar.low, price) });

  return (event: StreamEvent): void => {
    if (event.type === "kline") {
      const key = `${event.symbol}:${event.timeframe}`;
      const old = series.get(key);
      if (old && event.bar.time < old.bar.time) return;
      const entry = old ?? { symbol: event.symbol, timeframe: event.timeframe, bar: event.bar, tradedAt: 0, price: 0, sentAt: 0, queued: false };
      series.set(key, entry);
      // A frame made before the latest trade must not pull the price back.
      const behind = entry.tradedAt > (event.at ?? Infinity) && entry.tradedAt >= event.bar.time && entry.tradedAt < nextBarTime(event.bar.time, event.timeframe);
      entry.bar = behind ? withPrice(event.bar, entry.price) : event.bar;
      flush(entry);
    } else if (event.type === "trade" && event.time) {
      for (const entry of series.values()) {
        if (entry.symbol !== event.symbol || event.time < entry.tradedAt) continue;
        if (event.time < entry.bar.time || event.time >= nextBarTime(entry.bar.time, entry.timeframe)) continue;
        entry.tradedAt = event.time;
        entry.price = event.price;
        entry.bar = withPrice(entry.bar, event.price);
        flush(entry);
      }
    }
  };
}
