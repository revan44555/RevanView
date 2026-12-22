type SessionClock = { day: number; minutes: number };

const WEEKDAYS: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function clockInZone(timestampSeconds: number, timeZone: string): SessionClock | null {
  if (!Number.isFinite(timestampSeconds)) return null;
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, formatter);
  }
  try {
    const parts = formatter.formatToParts(new Date(timestampSeconds * 1000));
    const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    const day = WEEKDAYS[value("weekday")];
    const hour = Number(value("hour")) % 24;
    const minute = Number(value("minute"));
    if (day === undefined || !Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return { day, minutes: hour * 60 + minute };
  } catch {
    return null;
  }
}

function isSessionOpen(clock: SessionClock | null, openHour: number, closeHour: number): boolean {
  if (!clock || clock.day === 0 || clock.day === 6) return false;
  return clock.minutes >= openHour * 60 && clock.minutes < closeHour * 60;
}

/**
 * Approximate FX session shading using each venue's own wall clock. IANA time
 * zones keep London/New York/Sydney boundaries aligned through DST changes.
 * Overlaps get a distinct shade instead of an unreachable New York branch.
 */
export function forexSessionColor(timestampSeconds: number): string {
  const sydney = isSessionOpen(clockInZone(timestampSeconds, "Australia/Sydney"), 8, 17);
  const london = isSessionOpen(clockInZone(timestampSeconds, "Europe/London"), 8, 17);
  const newYork = isSessionOpen(clockInZone(timestampSeconds, "America/New_York"), 8, 17);
  const active = Number(sydney) + Number(london) + Number(newYork);

  if (active > 1) return "rgba(170,120,255,0.05)";
  if (sydney) return "rgba(255,200,50,0.04)";
  if (london) return "rgba(50,200,255,0.04)";
  if (newYork) return "rgba(255,80,80,0.04)";
  return "transparent";
}
