import { TickMarkType, type Time } from "lightweight-charts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chartTimeFormatters } from "./chart-time.ts";

const before = process.env.TZ;
beforeAll(() => { process.env.TZ = "Asia/Baku"; });
afterAll(() => { process.env.TZ = before; });

const at = (iso: string) => (Date.parse(iso) / 1000) as Time;

describe("chartTimeFormatters", () => {
  it("shows intraday bars on the viewer's clock", () => {
    const f = chartTimeFormatters(15 * 60_000, "en-GB");
    expect(f.tickMarkFormatter(at("2026-12-24T10:15:00Z"), TickMarkType.Time)).toBe("14:15");
    expect(f.timeFormatter(at("2026-12-24T22:00:00Z"))).toContain("25 Dec");
  });

  it("keeps the UTC date on daily bars", () => {
    process.env.TZ = "America/New_York";
    const f = chartTimeFormatters(86_400_000, "en-GB");
    expect(f.tickMarkFormatter(at("2026-12-24T00:00:00Z"), TickMarkType.DayOfMonth)).toBe("24");
    expect(f.timeFormatter(at("2026-12-24T00:00:00Z"))).not.toContain(":");
  });
});
