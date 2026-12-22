import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../services/api.ts";
import type { Candle } from "../../services/schemas.ts";
import { StrategyTesterPanel } from "./ScriptWorkspacePanels.tsx";

vi.mock("../../services/api.ts", () => ({
  api: { getCandlesWithMeta: vi.fn() },
}));

const historicalCandles: Array<Candle & { timestamp: number }> = [
  { time: 1_735_689_600, timestamp: 1_735_689_600, open: 100, high: 102, low: 99, close: 101, volume: 10 },
  { time: 1_735_776_000, timestamp: 1_735_776_000, open: 101, high: 103, low: 100, close: 102, volume: 12 },
  { time: 1_735_862_400, timestamp: 1_735_862_400, open: 102, high: 104, low: 101, close: 103, volume: 14 },
];

describe("StrategyTesterPanel historical range", () => {
  beforeEach(() => {
    vi.mocked(api.getCandlesWithMeta).mockReset();
  });

  it("loads an independent date range for the active symbol and timeframe", async () => {
    vi.mocked(api.getCandlesWithMeta).mockResolvedValue({
      candles: [historicalCandles[2]!, historicalCandles[0]!, historicalCandles[1]!, historicalCandles[1]!],
      metadata: { historicalCoverageStart: null, isPartial: false, backfillQueued: false },
    });

    render(
      <StrategyTesterPanel
        candles={[{ time: 1, open: 10, high: 11, low: 9, close: 10, volume: 1 }]}
        symbol="BTCUSD"
        timeframe="1h"
      />,
    );

    fireEvent.change(screen.getByLabelText("Backtest start date"), { target: { value: "2025-01-01" } });
    fireEvent.change(screen.getByLabelText("Backtest end date"), { target: { value: "2025-01-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Load date range" }));

    await waitFor(() => {
      expect(api.getCandlesWithMeta).toHaveBeenCalledWith(
        "BTCUSD",
        "1h",
        undefined,
        {
          fromMs: new Date("2025-01-01T00:00:00").getTime(),
          toMs: new Date("2025-01-03T00:00:00").getTime() + 86_400_000,
        },
      );
    });
    expect(await screen.findByText(/2025-01-01 – 2025-01-03 · 3 candles loaded/)).toBeInTheDocument();
  });

  it("reports an empty historical response instead of silently falling back to chart candles", async () => {
    vi.mocked(api.getCandlesWithMeta).mockResolvedValue({
      candles: [],
      metadata: { historicalCoverageStart: null, isPartial: false, backfillQueued: false },
    });

    render(
      <StrategyTesterPanel
        candles={historicalCandles}
        symbol="ETHUSD"
        timeframe="15m"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Load date range" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/No candles were returned/);
    expect(screen.getByText(/0 candles loaded/)).toBeInTheDocument();
  });

  it("returns to chart history after a custom range is loaded", async () => {
    vi.mocked(api.getCandlesWithMeta).mockResolvedValue({
      candles: historicalCandles,
      metadata: { historicalCoverageStart: null, isPartial: false, backfillQueued: false },
    });

    render(
      <StrategyTesterPanel
        candles={[{ time: 10, open: 20, high: 21, low: 19, close: 20, volume: 2 }]}
        symbol="SOLUSD"
        timeframe="4h"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Load date range" }));
    await screen.findByRole("button", { name: "Use chart data" });
    fireEvent.click(screen.getByRole("button", { name: "Use chart data" }));

    expect(screen.getByText(/1 candles currently loaded in the chart/)).toBeInTheDocument();
  });
});
