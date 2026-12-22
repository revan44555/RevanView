# News and Economic Calendar Provider Integration

Status: design decision; provider credentials and production hosting are not configured.

## Current behavior

- The News tab renders labelled placeholder records from `src/pages/trading/mock-market-data.ts`.
- The Calendar tab offers a TradingView economic-calendar embed and a sample-data table. The embed is already the live-data path when enabled.
- `api.getEconomicCalendar()` currently returns an empty array. Consequently, the chart's economic-event overlay has no live event source.
- Hyperliquid mode deliberately hides the News and Calendar tabs and blocks TradingView embeds. Do not weaken that security boundary: third-party scripts must not execute in the same origin as the browser-held Hyperliquid agent key.

## Recommended provider split

### News: Marketaux behind a server-side proxy

Marketaux documents global financial news, entity matching, and entity sentiment. Its current Free plan advertises 25 requests/day and up to 3 articles/request. This is suitable for a low-volume development integration, not a high-volume public news terminal.

Integration requirements:

1. Keep the Marketaux token on a server/edge runtime. The API accepts the token as a query parameter; placing it in a `VITE_*` variable or browser request exposes it to every visitor.
2. Add a same-origin server/edge endpoint (for example, `/api/news`) that validates query filters, applies a strict timeout, enforces a bounded response size, and never forwards arbitrary URLs.
3. Cache normalized responses server-side. Use a short freshness window and stale-if-error behavior; do not issue a provider request for every component mount.
4. Normalize each item to a stable ID, title, source name, canonical article URL, published timestamp, related symbols/entities, and optional provider sentiment. Sentiment must be labelled as provider-generated analysis, not as a trading signal or a prediction.
5. Display provider/source attribution and a link to the original article. Do not copy full article bodies.
6. Treat missing sentiment as unavailable, not neutral. Do not infer bullish/bearish sentiment from headline text.
7. Show explicit loading, empty, stale-cache, rate-limit, and provider-error states. Never silently substitute sample headlines in a live feed.

### Economic calendar: retain TradingView embed for the first live UI

The repository already contains a TradingView calendar embed and a CSP gate for it. Keep it as the live calendar presentation for now. It is an embedded widget, not a structured event API: it cannot feed the chart overlay's event markers or the existing `EconomicCalendarEvent[]` contract.

For structured calendar data, select a licensed API before implementation. Trading Economics exposes a calendar API and streaming updates, but access requires a subscribed plan/key; its current pricing page describes paid API access. Do not assume the former public guest key is available. A free Finance Calendar Developer key is limited to personal/internal development and is not a production customer-facing license. Do not ship either provider's key in the browser.

When a structured provider is approved, implement a server-side adapter that normalizes:
- stable event ID;
- UTC timestamp (with source timezone documented);
- country and currency;
- event name;
- impact level;
- actual, forecast/consensus, and previous values;
- source/provider attribution and last-updated timestamp.

The server adapter must support bounded date ranges and currency/country filters, cache responses, deduplicate events, and return explicit provider freshness/error metadata. Only then should `api.getEconomicCalendar()` and the chart overlay consume those normalized events.

## Separation and security constraints

- News/calendar data services are independent of chart indicators and independent of the Backtest engine.
- Do not add indicators, technical-analysis signals, or strategy outputs to news sentiment.
- Do not use news or calendar data as Backtest inputs in this integration.
- Do not add credentials to `VITE_*`, commit secrets, or call credentialed provider endpoints directly from the browser.
- Keep the Hyperliquid TradingView-script restriction unchanged.
- No provider outage may block chart candles, order management, or paper trading.

## Required tests before enabling a live provider

- Schema validation for malformed and partial provider responses.
- Correct UTC parsing, daylight-saving boundaries, and date-range filtering.
- Stable deduplication and sorting for repeated events/articles.
- Cache hit, cache expiry, stale-if-error, timeout, 429/rate-limit, 5xx, and invalid-credential behavior.
- Attribution and canonical source URL are preserved through normalization and UI rendering.
- Empty results are distinct from loading and provider failure.
- No credentials appear in client bundles, browser-visible URLs, logs, or test snapshots.
- Hyperliquid mode never loads the TradingView script or contacts the news/calendar provider.
- Provider failures do not affect chart, trading, or Backtest behavior.

## Configuration needed before production integration

- A Marketaux API token stored only in the server/edge secret store.
- A server/edge deployment target for the same-origin proxy. The current repository is a static Vite app and does not currently contain a general-purpose API worker.
- A licensed structured economic-calendar provider if event markers are required; the TradingView embed alone cannot supply structured overlay events.
