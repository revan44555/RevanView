/** Open time of the bar after the one that opened at `open` (both unix ms). */
const UNIT: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

export function nextBarTime(open: number, timeframe: string): number {
  const count = parseInt(timeframe, 10);
  const unit = timeframe.slice(-1);
  if (unit === "M") {
    const date = new Date(open);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1);
  }
  return open + count * (UNIT[unit] ?? 60_000);
}
