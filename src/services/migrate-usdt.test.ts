import { beforeEach, describe, expect, it } from "vitest";
import { migrateToUsdtNames } from "./migrate-usdt.ts";

describe("migrateToUsdtNames", () => {
  beforeEach(() => localStorage.clear());

  it("renames saved symbols in keys and values, once", () => {
    localStorage.setItem("tf_BTCUSD", "1h");
    localStorage.setItem("paper", JSON.stringify({ a: "ETHUSD", b: "BTCUSDT", c: ["SOLUSD", 1] }));
    migrateToUsdtNames(localStorage);
    migrateToUsdtNames(localStorage);
    expect(localStorage.getItem("tf_BTCUSDT")).toBe("1h");
    expect(localStorage.getItem("tf_BTCUSD")).toBeNull();
    expect(localStorage.getItem("paper")).toBe(JSON.stringify({ a: "ETHUSDT", b: "BTCUSDT", c: ["SOLUSDT", 1] }));
  });
});
