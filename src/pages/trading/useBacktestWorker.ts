import { useCallback, useEffect, useRef } from "react";
import type { Candle } from "../../services/schemas.ts";
import type {
  BacktestConfig,
  BacktestResult,
  WalkForwardConfig,
} from "../../services/backtest/index.ts";

type WorkerRequest =
  | { id: number; kind: "run"; candles: Candle[]; config: BacktestConfig }
  | { id: number; kind: "walk-forward"; candles: Candle[]; config: BacktestConfig; walkForward: WalkForwardConfig }
  | { id: number; kind: "monte-carlo"; result: BacktestResult };

type WorkerTask =
  | { kind: "run"; candles: Candle[]; config: BacktestConfig }
  | { kind: "walk-forward"; candles: Candle[]; config: BacktestConfig; walkForward: WalkForwardConfig }
  | { kind: "monte-carlo"; result: BacktestResult };

type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

type PendingTask = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
};

/** Owns the lazy worker lifecycle and correlates asynchronous backtest responses. */
export function useBacktestWorker(onError: (message: string) => void) {
  const workerRef = useRef<Worker | null>(null);
  const pendingRef = useRef<Map<number, PendingTask>>(new Map());
  const taskIdRef = useRef(0);

  useEffect(() => () => {
    // The tester can remain mounted inside a hidden mobile sheet. Do not start
    // a worker until the user actually runs a simulation.
    workerRef.current?.terminate();
    workerRef.current = null;
    for (const pending of pendingRef.current.values()) pending.reject(new Error("Backtest panel closed."));
    pendingRef.current.clear();
  }, []);

  return useCallback(<T,>(request: WorkerTask): Promise<T> => {
    let worker = workerRef.current;
    if (!worker) {
      try {
        worker = new Worker(new URL("../../services/backtest/backtest.worker.ts", import.meta.url), { type: "module" });
      } catch (cause) {
        const failure = cause instanceof Error ? cause : new Error("This browser could not start the backtest worker.");
        onError(failure.message);
        return Promise.reject(failure);
      }
      workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const response = event.data;
        const pending = pendingRef.current.get(response.id);
        if (!pending) return;
        pendingRef.current.delete(response.id);
        if (response.ok) pending.resolve(response.result);
        else pending.reject(new Error(response.error));
      };
      worker.onerror = () => {
        const failure = new Error("Backtest worker stopped unexpectedly. Reload the tester and try again.");
        for (const pending of pendingRef.current.values()) pending.reject(failure);
        pendingRef.current.clear();
        workerRef.current?.terminate();
        workerRef.current = null;
      };
    }
    const id = ++taskIdRef.current;
    return new Promise<T>((resolve, reject) => {
      pendingRef.current.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      try {
        worker.postMessage({ ...request, id } as WorkerRequest);
      } catch (cause) {
        pendingRef.current.delete(id);
        const message = cause instanceof Error
          ? cause.message
          : typeof cause === "object" && cause !== null && "message" in cause && typeof cause.message === "string"
            ? cause.message
            : "Backtest task could not be sent to the worker.";
        const failure = cause instanceof Error ? cause : new Error(message);
        onError(failure.message);
        reject(failure);
      }
    });
  }, [onError]);
}
