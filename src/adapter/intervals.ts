/** Bar arithmetic for timeframes written as Binance does: 45m, 3h, 1d, 1w, 1M. */
const UNIT: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const DAY = 86_400_000;
/** The epoch began on a Thursday; exchange weeks open on Monday. */
const MONDAY = 4 * DAY;

export const isTimeframe = (value: string): boolean => /^[1-9]\d{0,3}[mhdwM]$/.test(value);

/** Length of one bar; a month counts as 30 days. */
export function intervalMs(timeframe: string): number {
  const unit = timeframe.slice(-1);
  return (parseInt(timeframe, 10) || 1) * (unit === "M" ? 30 * DAY : (UNIT[unit] ?? 60_000));
}

/** Minute and hour bars restart at each UTC midnight. */
const intraday = (timeframe: string): boolean => /[mh]$/.test(timeframe);

/** Open time of the bar holding `time` (unix ms). */
export function bucketStart(time: number, timeframe: string): number {
  if (timeframe.endsWith("M")) {
    const date = new Date(time);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  }
  const ms = intervalMs(timeframe);
  const offset = intraday(timeframe) ? Math.floor(time / DAY) * DAY : timeframe.endsWith("w") ? MONDAY : 0;
  return Math.floor((time - offset) / ms) * ms + offset;
}

/** Open time of the bar after the one that opened at `open` (both unix ms). */
export function nextBarTime(open: number, timeframe: string): number {
  if (timeframe.endsWith("M")) {
    const date = new Date(open);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + parseInt(timeframe, 10), 1);
  }
  const next = open + intervalMs(timeframe);
  // The last bar of a day is cut short when the length does not divide it.
  return intraday(timeframe) ? Math.min(next, (Math.floor(open / DAY) + 1) * DAY) : next;
}
