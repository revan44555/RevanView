import { describe, expect, it } from "vitest";
import { positionOutcome } from "../lib/chart-plugins/drawing-tools/position-outcome.ts";
import type { DrawingLine } from "../pages/trading/constants.ts";

const long: DrawingLine = { id: "p", type: "position", side: "long", color: "#000", price: 100, targetPrice: 110, stopPrice: 90, time: 60, time2: 600 };
const short: DrawingLine = { ...long, side: "short", targetPrice: 90, stopPrice: 110 };
const bar = (time: number, low: number, high: number, close = (low + high) / 2) => ({ time, low, high, close });

describe("positionOutcome", () => {
  it("stays unlit until price comes to the entry", () => {
    expect(positionOutcome(long, [bar(60, 101, 105), bar(120, 102, 120)], 60)).toBeNull();
  });
  it("lights the side the close is on while the trade is open", () => {
    expect(positionOutcome(long, [bar(60, 99, 104, 103)], 60)).toMatchObject({ side: "gain", done: false });
    expect(positionOutcome(long, [bar(60, 99, 104, 103), bar(120, 95, 103, 96)], 60)).toMatchObject({ side: "loss", done: false });
  });
  it("settles on the first of target or stop", () => {
    expect(positionOutcome(long, [bar(60, 99, 101), bar(120, 101, 111), bar(180, 80, 100)], 60)).toMatchObject({ side: "gain", done: true });
    expect(positionOutcome(long, [bar(60, 99, 101), bar(120, 89, 101), bar(180, 100, 120)], 60)).toMatchObject({ side: "loss", done: true });
    expect(positionOutcome(short, [bar(60, 99, 101), bar(120, 89, 101)], 60)).toMatchObject({ side: "gain", done: true });
  });
  it("counts a candle reaching both as stopped, and ignores the entry candle's high", () => {
    expect(positionOutcome(long, [bar(60, 89, 111)], 60)).toMatchObject({ side: "loss", done: true });
    expect(positionOutcome(long, [bar(60, 99, 111, 105)], 60)).toMatchObject({ side: "gain", done: false });
  });
  it("follows each new candle from the entry one, then stops at the level", () => {
    const bars = [bar(60, 101, 103), bar(120, 99, 103, 102)];
    expect(positionOutcome(long, bars, 60)).toMatchObject({ from: 120, to: 120, price: 102 });
    expect(positionOutcome(long, [...bars, bar(180, 101, 106, 105)], 60)).toMatchObject({ from: 120, to: 180, price: 105 });
    const hit = [...bars, bar(180, 101, 112, 108), bar(240, 101, 120)];
    expect(positionOutcome(long, hit, 60)).toMatchObject({ from: 120, to: 180, price: 110, done: true });
  });
  it("only looks at candles inside the box", () => {
    expect(positionOutcome(long, [bar(0, 80, 120), bar(660, 80, 120)], 60)).toBeNull();
  });
});
