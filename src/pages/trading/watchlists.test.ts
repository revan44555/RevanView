import { beforeEach, describe, expect, it } from "vitest";
import { useWatchlists } from "./watchlists.ts";

describe("watchlists", () => {
  beforeEach(() => useWatchlists.setState({ lists: [], hidden: [], pinned: [], active: null }));

  it("keeps each named list's pairs apart from the others and from the main list", () => {
    const store = useWatchlists.getState();
    store.create("  Kripto ");
    store.setShown("BTCUSDT", true);
    store.create("Emtia");
    store.setShown("PAXGUSDT", true);
    store.create("   ");
    expect(useWatchlists.getState().lists.map((l) => [l.name, l.symbols])).toEqual([
      ["Kripto", ["BTCUSDT"]],
      ["Emtia", ["PAXGUSDT"]],
    ]);
    store.open(null);
    store.setShown("ETHUSDT", false);
    expect(useWatchlists.getState().hidden).toEqual(["ETHUSDT"]);
    store.remove(useWatchlists.getState().lists[0]!.id);
    expect(useWatchlists.getState().lists.map((l) => l.name)).toEqual(["Emtia"]);
  });
});
