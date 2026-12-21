import { beforeEach, describe, expect, it, vi } from "vitest";

const replayMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  start: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  stop: vi.fn(),
  setSpeed: vi.fn(),
  seek: vi.fn(),
  patchSession: vi.fn(),
}));

vi.mock("./replay.ts", () => replayMocks);

import { api } from "./api.ts";

describe("replay API account scoping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("forwards accountId when loading a replay session", async () => {
    await api.replayGetSession("account-42", "2026-12-21", "BTCUSD");

    expect(replayMocks.getSession).toHaveBeenCalledWith(
      "2026-12-21",
      "BTCUSD",
      "account-42",
    );
  });

  it("forwards accountId when starting replay", async () => {
    await api.replayStart("account-42", "2026-12-21", 2, "ETHUSD");

    expect(replayMocks.start).toHaveBeenCalledWith(
      "2026-12-21",
      2,
      "ETHUSD",
      "account-42",
    );
  });
});
