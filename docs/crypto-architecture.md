# Crypto paper trading: architecture

The crypto side is layered. Each layer only knows the one below it.

```
UI (chart, order ticket, tables)
  │  OpenChartsAdapter contract (src/adapter/types.ts)
src/crypto/adapter.ts      maps the session to the contract
src/crypto/paper/          session: wiring, persistence, catch-up
src/crypto/core/           matching, margin, risk. No DOM, no network, no clock of its own
src/crypto/data/           MarketSource: one implementation per venue
```

## Rules

- `core` never imports from `data`, `paper`, React or a venue.
- Money state is plain JSON, so it can be stored, migrated, tested and replayed.
- The engine is fed prices; it never fetches them.
- Every state change is reported as an `EngineEvent`. New features listen; they do not patch the engine.

## Price roles

| Price | Source | Used for |
|---|---|---|
| bid / ask | book ticker | market fills |
| last | aggregate trades | limit, stop and take-profit triggers |
| mark | mark price stream | unrealised P&L, margin, liquidation, funding |
| candles | kline stream | chart only |

## Where to add things

| Feature | Change |
|---|---|
| New order type (trailing stop, OCO) | one entry in `core/orders.ts` |
| Another exchange, or spot | implement `MarketSource` in `data/`; `Instrument.kind` says which rules apply |
| Exact maintenance tiers | pass another `tiersFor` to the engine |
| Other fee levels | `Instrument.makerFee` / `takerFee` |
| Depth-based slippage | pass another `fillPrice` to the engine |
| Server or IndexedDB storage | implement `StateStore` in `paper/storage.ts` |
| New saved field | bump `STATE_VERSION` and add a migration |
| Statistics, journal, alerts, bots | subscribe to `session.subscribe` |

## Known simplifications

- Maintenance tiers are approximate: the exchange's real brackets need an API key.
- Cross liquidation closes every cross position at once; the exchange reduces step by step.
- Market orders fill at the best bid or ask whatever their size.
- Time spent closed is replayed from 1-minute candles (at most 7 days). Inside one candle the
  adverse extreme is assumed to come first.
- Only one open tab runs triggers; the others mirror its saved state.
