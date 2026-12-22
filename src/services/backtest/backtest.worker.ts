import type { Candle } from "../schemas.ts";
import { runBacktest, runWalkForward, runMonteCarlo, type BacktestConfig, type BacktestResult, type WalkForwardConfig } from "./index.ts";
import { candleEngulfingStrategy } from "./strategies/candleEngulfing.ts";

type WorkerRequest =
  | { id: number; kind: "run"; candles: Candle[]; config: BacktestConfig }
  | { id: number; kind: "walk-forward"; candles: Candle[]; config: BacktestConfig; walkForward: WalkForwardConfig }
  | { id: number; kind: "monte-carlo"; result: BacktestResult };

type WorkerResponse = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    let result: unknown;
    if (request.kind === "run") {
      result = runBacktest(request.candles, request.config, candleEngulfingStrategy);
    } else if (request.kind === "walk-forward") {
      result = runWalkForward(request.candles, request.config, request.walkForward, candleEngulfingStrategy);
    } else {
      result = runMonteCarlo(request.result, { simulations: 1_000, seed: 12_345 });
    }
    const response: WorkerResponse = { id: request.id, ok: true, result };
    self.postMessage(response);
  } catch (cause) {
    const response: WorkerResponse = {
      id: request.id,
      ok: false,
      error: cause instanceof Error ? cause.message : "Backtest calculation failed.",
    };
    self.postMessage(response);
  }
};
