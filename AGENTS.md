# AI Agent Instructions

## Working agreement

- Work directly on `main`. Do not create feature branches or pull requests unless the repository owner explicitly asks.
- Read `docs/ARCHITECTURE.md` before making cross-cutting changes.
- Prefer small, isolated commits with descriptive messages.
- Do not claim a check passed unless it was actually run and its result was observed.
- Never commit credentials, tokens, private URLs, or local environment files.

## Architecture rules

- Keep `ChartPanel.tsx` as the chart composition/orchestration component. New calculations, synchronization, data conversion, overlays, and UI panels belong in focused modules under `src/pages/trading/` or the existing `src/lib/` areas.
- Keep market/trading integrations behind `src/adapter/` and the API facade in `src/services/api.ts`. Do not introduce direct exchange HTTP calls inside React components.
- Keep server/cache state in TanStack Query and shared client state in the existing Zustand stores. Avoid duplicating the same state in component state.
- Put reusable pure calculations in `src/lib/`; keep React hooks in focused `use*.ts` modules.
- Keep chart drawing primitives and interaction mechanics in `src/lib/chart-plugins/drawing-tools/`, not in page components.
- Add shared types to the nearest domain module; do not create a generic catch-all types file.
- Preserve strict TypeScript settings, including `noUncheckedIndexedAccess` and unused-code checks.

## Product constraints

- Clearly label interface placeholders. Pine-style script editing is not Pine Script execution; the Strategy Tester is not a working backtest engine until a runtime exists.
- Do not add DOM/order-flow, Footprint, CVD, Delta Tooltip, or similar order-flow features unless explicitly requested.
- Do not represent paper trading, replayed quotes, or demo market data as live exchange execution or live market data.
- Prefer additive, testable improvements over broad rewrites. Do not remove existing features to simplify a refactor.

## Before finishing

1. Run `npm run typecheck`.
2. Run `npm run lint -- --max-warnings=0`.
3. Run `npm run test`.
4. Run `npm run build`.
5. If any command cannot be run, state that clearly and do not imply it passed.
6. Update relevant documentation when adding or moving a feature.
