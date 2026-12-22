import { describe, expect, it } from "vitest";
import { buildReplayMarker } from "./chart-replay-markers.ts";

describe("buildReplayMarker", () => {
  const timestamp = "2024-01-01T00:07:30.000Z";

  it("buckets entry markers to the selected timeframe and uses side direction", () => {
    expect(buildReplayMarker({
      type: "entry",
      timestamp,
      side: "BUY",
      pnl: null,
    }, "5m")).toEqual({
      time: 1_704_067_500,
      position: "belowBar",
      color: "#2196F3",
      shape: "arrowUp",
      text: "B",
    });
  });

  it("marks profitable and losing exits on opposite sides", () => {
    expect(buildReplayMarker({
      type: "exit",
      timestamp,
      side: null,
      pnl: 12.4,
    }, "5m")).toMatchObject({
      position: "aboveBar",
      color: "#0ecb81",
      shape: "circle",
      text: "+$12",
    });

    expect(buildReplayMarker({
      type: "exit",
      timestamp,
      side: null,
      pnl: -8.6,
    }, "5m")).toMatchObject({
      position: "belowBar",
      color: "#f6465d",
      shape: "circle",
      text: "$-9",
    });
  });

  it("preserves rule codes for violation markers", () => {
    expect(buildReplayMarker({
      type: "violation",
      timestamp,
      side: null,
      pnl: null,
      ruleCode: "MAX_DD",
    }, "5m")).toMatchObject({
      position: "aboveBar",
      color: "#FF1744",
      shape: "square",
      text: "MAX_DD",
    });
  });

  it("ignores events with invalid timestamps", () => {
    expect(buildReplayMarker({
      type: "entry",
      timestamp: "not-a-date",
      side: "BUY",
      pnl: null,
    }, "5m")).toBeNull();
  });
});
