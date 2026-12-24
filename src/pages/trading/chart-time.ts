import { TickMarkType, type Time } from "lightweight-charts";

/**
 * The library prints every time as UTC. These formatters show the viewer's own
 * clock instead. Daily and longer bars start at 00:00 UTC and name a UTC date,
 * so they stay in UTC: west of Greenwich a local date would be a day early.
 */
const DAY_SECONDS = 86_400;

export function chartTimeFormatters(timeframeMs: number, locale?: string) {
  const timeZone = timeframeMs >= DAY_SECONDS * 1000 ? "UTC" : undefined;
  const cache = new Map<string, Intl.DateTimeFormat>();
  const format = (time: Time, options: Intl.DateTimeFormatOptions): string => {
    if (typeof time !== "number") return String(typeof time === "string" ? time : `${time.year}-${time.month}-${time.day}`);
    const key = JSON.stringify(options);
    let formatter = cache.get(key);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone });
      cache.set(key, formatter);
    }
    return formatter.format(time * 1000);
  };
  const clock: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

  return {
    /** Crosshair label. */
    timeFormatter: (time: Time) =>
      format(time, { day: "2-digit", month: "short", year: "2-digit", ...(timeZone ? {} : clock) }),
    /** Time axis. */
    tickMarkFormatter: (time: Time, type: TickMarkType) => {
      if (type === TickMarkType.Year) return format(time, { year: "numeric" });
      if (type === TickMarkType.Month) return format(time, { month: "short" });
      if (type === TickMarkType.DayOfMonth) return format(time, { day: "numeric" });
      if (type === TickMarkType.TimeWithSeconds) return format(time, { ...clock, second: "2-digit" });
      return format(time, clock);
    },
  };
}
