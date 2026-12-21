import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenChartsAdapter } from "../adapter/types.ts";
import { setAdapter } from "../adapter/registry.ts";
import { wsClient } from "./ws.ts";

function makeAdapter() {
  return {
    marketData: {
      subscribe: vi.fn(() => () => undefined),
      connect: vi.fn(async () => undefined),
      disconnect: vi.fn(),
      getConnectionState: vi.fn(() => "connected" as const),
      setSymbolInterest: vi.fn(),
    },
  } as unknown as OpenChartsAdapter;
}

const restoreAdapters: Array<() => void> = [];

afterEach(() => {
  wsClient.disconnect();
  for (const restore of restoreAdapters.splice(0).reverse()) restore();
});

describe("shared adapter WebSocket lifecycle", () => {
  it("keeps the transport connected until every retained consumer releases it", async () => {
    const current = makeAdapter();
    restoreAdapters.push(setAdapter(current));

    const releaseFirst = wsClient.retain();
    const releaseSecond = wsClient.retain();
    await Promise.resolve();
    await Promise.resolve();

    expect(current.marketData.connect).toHaveBeenCalledTimes(1);
    expect(current.marketData.subscribe).toHaveBeenCalledTimes(1);

    releaseFirst();
    releaseFirst();
    expect(current.marketData.disconnect).not.toHaveBeenCalled();

    releaseSecond();
    expect(current.marketData.disconnect).toHaveBeenCalledTimes(1);
    expect(current.marketData.subscribe).toHaveBeenCalledTimes(1);
  });

  it("disconnects the previous adapter when the active adapter is replaced", async () => {
    const first = makeAdapter();
    const second = makeAdapter();
    restoreAdapters.push(setAdapter(first));
    const release = wsClient.retain();
    await Promise.resolve();
    await Promise.resolve();

    restoreAdapters.push(setAdapter(second));
    await Promise.resolve();
    await Promise.resolve();

    expect(first.marketData.disconnect).toHaveBeenCalledTimes(1);
    expect(second.marketData.connect).toHaveBeenCalledTimes(1);

    release();
    expect(second.marketData.disconnect).toHaveBeenCalledTimes(1);
  });
});
