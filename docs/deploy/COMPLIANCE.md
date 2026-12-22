# Compliance deployment boundary

This note distinguishes controls that can be deployed at the website edge from controls that can actually prevent an order from reaching Hyperliquid.

## 1. Website geo restriction

The Cloudflare sample in `cloudflare-geo-worker.js` can deny requests to the website before the static app is served. Deploy it as a Worker route for the entire production hostname and make the origin inaccessible except through Cloudflare; otherwise a user may reach the origin directly.

Configure these Worker variables only after qualified counsel has approved the policy:

- `BLOCKED_COUNTRIES`: comma-separated ISO-3166 alpha-2 codes. The sample values in other docs are examples, not a legal determination.
- `BLOCK_UNKNOWN_COUNTRY=true`: fail closed when Cloudflare cannot determine a country. This can deny legitimate users when geolocation is unavailable.
- `BLOCK_TOR=true`: block Cloudflare's `T1` Tor country marker. This does not detect every proxy or VPN.

Set the front-end build variable `VITE_GEO_CHECK_URL=/geo`. The browser check improves the user experience; the Worker route is the enforcement point for access to the website. Test allowed, blocked, unknown, Tor, static-asset, and direct-origin requests from the deployed environment. IP geolocation is imperfect and does not defeat VPNs or proxies.

## 2. Wallet screening is not server-enforced

The current app creates an `ExchangeClient` in the browser and signs Hyperliquid L1 actions with the user's browser-held agent key. The signed request is sent directly to Hyperliquid. A user can modify the app, skip `ComplianceGate`, or call Hyperliquid directly.

Consequently:

- `VITE_SCREEN_URL` and `isAddressBlocked()` are advisory client controls, not a security boundary.
- Adding a screening endpoint or proxying the website does **not** force signed orders through that endpoint.
- A server-side screening decision cannot reliably stop a direct-to-Hyperliquid order while the user retains an agent key that can submit orders directly.

Do not describe wallet screening as enforced until the order-submission architecture changes and is independently tested.

## 3. Architecture decision required before server-side wallet enforcement

There are only a few viable directions, each with material trade-offs:

1. **Venue-enforced restriction:** use a restriction mechanism that Hyperliquid itself enforces for every relevant account and action, if one is available and contractually appropriate. Verify the exact semantics with Hyperliquid; do not assume a front-end setting provides this.
2. **Trusted order relay / signing service:** route every order through a server that performs screening and policy checks. This requires redesigning agent-key custody/signing, authentication, replay protection, rate limits, audit logging, outage behavior, and incident response. It also changes the trust and security model; never upload users' main-wallet private keys.
3. **Keep direct non-custodial signing:** retain the current model and accurately label wallet screening as advisory. Do not claim server-side enforcement.

A relay alone is insufficient if users still possess an agent key accepted by Hyperliquid: they can bypass the relay. Any relay design must remove that bypass, not merely change the normal UI request path.

## 4. Launch gate

Before enabling real-money trading, obtain a documented architecture decision and qualified legal review. Test the enforcement boundary by attempting to submit an order while bypassing the app UI and calling the venue endpoint directly. A passing browser test is not evidence that direct venue access is blocked.
