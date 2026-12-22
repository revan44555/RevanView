import { describe, expect, it } from "vitest";
import { forexSessionColor } from "./forex-sessions.ts";

const at = (iso: string) => Date.parse(iso) / 1000;

describe("forexSessionColor", () => {
  it("marks the London session independently", () => {
    expect(forexSessionColor(at("2026-01-12T09:00:00Z"))).toBe("rgba(50,200,255,0.04)");
  });

  it("marks the London/New York overlap in winter", () => {
    expect(forexSessionColor(at("2026-01-12T14:00:00Z"))).toBe("rgba(170,120,255,0.05)");
  });

  it("moves the New York overlap with daylight saving time", () => {
    expect(forexSessionColor(at("2026-07-13T12:00:00Z"))).toBe("rgba(170,120,255,0.05)");
    expect(forexSessionColor(at("2026-07-13T11:00:00Z"))).toBe("rgba(50,200,255,0.04)");
  });

  it("marks the Sydney session and leaves closed hours transparent", () => {
    expect(forexSessionColor(at("2026-07-13T22:00:00Z"))).toBe("rgba(255,200,50,0.04)");
    expect(forexSessionColor(at("2026-07-13T21:00:00Z"))).toBe("transparent");
  });

  it("returns transparent for invalid timestamps", () => {
    expect(forexSessionColor(Number.NaN)).toBe("transparent");
  });
});
