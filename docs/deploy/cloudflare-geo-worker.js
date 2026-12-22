// SAMPLE ONLY. Not legal advice; have counsel decide the country and access policy.
//
// Cloudflare Worker for edge geo restriction. Route yourdomain.com/* to this
// Worker and keep the static origin private/unreachable except through Cloudflare.
// Set:
//   BLOCKED_COUNTRIES="KP,IR,SY,CU"   (example only; counsel must decide)
//   BLOCK_UNKNOWN_COUNTRY="true"     (recommended fail-closed production policy)
//   BLOCK_TOR="true"                 (default true)
// Front-end build env: VITE_GEO_CHECK_URL=/geo
//
// Important: this controls access to this website, not direct calls to
// Hyperliquid. Browser-held agent keys can submit signed orders directly to
// Hyperliquid, bypassing this Worker. See docs/deploy/COMPLIANCE.md.

function parseCountries(value) {
  return new Set(
    (value || "")
      .split(",")
      .map((country) => country.trim().toUpperCase())
      .filter((country) => /^[A-Z]{2}$/.test(country)),
  );
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, private",
      "x-content-type-options": "nosniff",
    },
  });
}

function deniedResponse() {
  return new Response("This service is not available in your region.", {
    status: 451,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const blockedCountries = parseCountries(env.BLOCKED_COUNTRIES);
    // request.cf.country is supplied by Cloudflare. Do not trust a country
    // value supplied in a query parameter or request body.
    const country = String(
      request.cf?.country || request.headers.get("CF-IPCountry") || "XX",
    ).trim().toUpperCase();
    const isUnknown = country === "XX" || country === "";
    const isTor = country === "T1";
    const denied =
      blockedCountries.has(country) ||
      (isUnknown && env.BLOCK_UNKNOWN_COUNTRY === "true") ||
      (isTor && env.BLOCK_TOR !== "false");

    if (url.pathname === "/geo") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return jsonResponse({ error: "method_not_allowed" }, 405);
      }
      return jsonResponse({ allowed: !denied, country });
    }

    if (denied) return deniedResponse();
    return fetch(request);
  },
};
