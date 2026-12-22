import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import worker from "./cloudflare-geo-worker.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function request(path = "/", country, method = "GET") {
  const headers = new Headers();
  if (country) headers.set("CF-IPCountry", country);
  return new Request(`https://app.example.test${path}`, { method, headers });
}

describe("Cloudflare geo worker", () => {
  it("denies configured countries before the origin is reached", async () => {
    globalThis.fetch = () => {
      throw new Error("origin must not be called for a blocked country");
    };
    const response = await worker.fetch(request("/", "ir"), { BLOCKED_COUNTRIES: "IR, KP" });
    assert.equal(response.status, 451);
    assert.match(await response.text(), /not available in your region/i);
  });

  it("fails closed for unknown country when configured", async () => {
    globalThis.fetch = () => { throw new Error("origin must not be called for unknown country"); };
    const response = await worker.fetch(request("/"), { BLOCK_UNKNOWN_COUNTRY: "true" });
    assert.equal(response.status, 451);
  });

  it("blocks Cloudflare's Tor country marker by default", async () => {
    globalThis.fetch = () => { throw new Error("origin must not be called for Tor traffic"); };
    const response = await worker.fetch(request("/", "T1"), {});
    assert.equal(response.status, 451);
  });

  it("allows an unblocked country through to the origin", async () => {
    globalThis.fetch = async () => new Response("origin-ok", { status: 200 });
    const response = await worker.fetch(request("/", "US"), { BLOCKED_COUNTRIES: "IR,KP" });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "origin-ok");
  });

  it("returns a private, non-cacheable geo decision", async () => {
    const response = await worker.fetch(request("/geo", "US"), {});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store, private");
    assert.deepEqual(await response.json(), { allowed: true, country: "US" });
  });

  it("rejects non-read methods on the geo endpoint", async () => {
    const response = await worker.fetch(request("/geo", "US", "POST"), {});
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("cache-control"), "no-store, private");
  });
});
