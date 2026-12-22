import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BacktestResult } from "../../services/backtest/index.ts";
import { useBacktestWorker } from "./useBacktestWorker.ts";

class MockWorker {
  static instances: MockWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();

  constructor(_url: URL, _options?: WorkerOptions) {
    MockWorker.instances.push(this);
  }
}

describe("useBacktestWorker", () => {
  beforeEach(() => {
    MockWorker.instances = [];
    vi.stubGlobal("Worker", MockWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts lazily, resolves the matching task and terminates on unmount", async () => {
    const onError = vi.fn();
    const { result, unmount } = renderHook(() => useBacktestWorker(onError));

    expect(MockWorker.instances).toHaveLength(0);

    let task!: Promise<string>;
    act(() => {
      task = result.current<string>({
        kind: "monte-carlo",
        result: {} as BacktestResult,
      });
    });

    const worker = MockWorker.instances[0]!;
    expect(worker.postMessage).toHaveBeenCalledWith({
      kind: "monte-carlo",
      result: {},
      id: 1,
    });

    act(() => {
      worker.onmessage?.({
        data: { id: 1, ok: true, result: "completed" },
      } as MessageEvent);
    });

    await expect(task).resolves.toBe("completed");
    unmount();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports worker construction failures to the caller", async () => {
    const onError = vi.fn();
    vi.stubGlobal("Worker", class {
      constructor() {
        throw new Error("worker unavailable");
      }
    });
    const { result } = renderHook(() => useBacktestWorker(onError));

    let task!: Promise<string>;
    act(() => {
      task = result.current<string>({
        kind: "monte-carlo",
        result: {} as BacktestResult,
      });
    });

    await expect(task).rejects.toThrow("worker unavailable");
    expect(onError).toHaveBeenCalledWith("worker unavailable");
  });
  it("cleans up the pending task when postMessage throws", async () => {
    const onError = vi.fn();
    const { result, unmount } = renderHook(() => useBacktestWorker(onError));
    let task!: Promise<string>;
    act(() => {
      task = result.current<string>({
        kind: "monte-carlo",
        result: {} as BacktestResult,
      });
    });

    const worker = MockWorker.instances[0]!;
    worker.postMessage.mockImplementationOnce(() => {
      throw new DOMException("could not clone payload", "DataCloneError");
    });

    // The first request above was already posted, so issue a second request
    // to exercise synchronous structured-clone failure.
    let failedTask!: Promise<string>;
    act(() => {
      failedTask = result.current<string>({
        kind: "monte-carlo",
        result: {} as BacktestResult,
      });
    });

    await expect(failedTask).rejects.toThrow("could not clone payload");
    expect(onError).toHaveBeenCalledWith("could not clone payload");

    act(() => {
      worker.onmessage?.({
        data: { id: 1, ok: true, result: "first completed" },
      } as MessageEvent);
    });
    await expect(task).resolves.toBe("first completed");
    unmount();
  });

});