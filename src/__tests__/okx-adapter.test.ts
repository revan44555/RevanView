import { EventEmitter } from "events";
import { describe, expect, it, vi } from "vitest";
import { WebsocketClient } from "okx-api";
import { createOkxMarketData } from "../../examples/okx-adapter/okx-adapter";

describe("createOkxMarketData with a caller-owned WebSocket client", () => {
  it("removes only its own listeners and subscriptions on disconnect", async () => {
    const emitter = new EventEmitter();
    const subscribe = vi.fn();
    const unsubscribe = vi.fn().mockReturnValue([]);
    const closeAll = vi.fn();
    const client = Object.assign(emitter, { subscribe, unsubscribe, closeAll }) as unknown as WebsocketClient;

    const externalUpdateListener = vi.fn();
    client.on("update", externalUpdateListener);

    const source = createOkxMarketData({ symbols: ["BTCUSD"], wsClient: client });
    source.connect?.();

    await vi.waitFor(() => expect(subscribe).toHaveBeenCalledTimes(1));

    source.disconnect?.();

    expect(unsubscribe).toHaveBeenCalledWith([
      { channel: "tickers", instId: "BTC-USDT" },
    ]);
    expect(closeAll).not.toHaveBeenCalled();
    expect(client.listenerCount("update")).toBe(1);
    expect(client.listeners("update")).toContain(externalUpdateListener);
  });
});
