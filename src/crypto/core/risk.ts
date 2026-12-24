/**
 * Maintenance margin and liquidation price.
 *
 * The tables below are approximations of the exchange's notional brackets (the
 * real ones need a signed API call). Swap them by passing `tiersFor` to the engine.
 */

export interface Tier {
  /** Upper notional bound of the bracket, in quote currency. */
  upTo: number;
  mmr: number;
  maxLeverage: number;
  /** Maintenance amount that keeps the requirement continuous between brackets. */
  cum: number;
}

export type TiersFor = (symbol: string) => readonly Tier[];

export function buildTiers(rows: ReadonlyArray<readonly [upTo: number, mmr: number, maxLeverage: number]>): Tier[] {
  let cum = 0;
  return rows.map(([upTo, mmr, maxLeverage], i) => {
    const previous = rows[i - 1];
    if (previous) cum += previous[0] * (mmr - previous[1]);
    return { upTo, mmr, maxLeverage, cum };
  });
}

const MAJOR = buildTiers([
  [50_000, 0.004, 125], [600_000, 0.005, 100], [3_000_000, 0.01, 50],
  [12_000_000, 0.025, 20], [70_000_000, 0.05, 10], [Infinity, 0.1, 5],
]);
const ALT = buildTiers([
  [5_000, 0.01, 75], [50_000, 0.015, 50], [600_000, 0.025, 20], [3_000_000, 0.05, 10], [Infinity, 0.1, 5],
]);

export const defaultTiers: TiersFor = (symbol) => (/^(BTC|ETH)USD[TC]$/.test(symbol) ? MAJOR : ALT);

export function tierFor(tiers: readonly Tier[], notional: number): Tier {
  return tiers.find((t) => notional <= t.upTo) ?? tiers[tiers.length - 1]!;
}

export function maintenanceMargin(tiers: readonly Tier[], notional: number): number {
  const tier = tierFor(tiers, notional);
  return Math.max(0, notional * tier.mmr - tier.cum);
}

/**
 * Mark price at which `collateral + PnL` falls to the maintenance margin.
 * Returns null when no positive price does (a fully collateralised long).
 */
export function liquidationPrice(
  tiers: readonly Tier[],
  quantity: number,
  entryPrice: number,
  collateral: number,
): number | null {
  const size = Math.abs(quantity);
  if (!size) return null;
  const direction = Math.sign(quantity);
  let lower = 0;
  for (const tier of tiers) {
    // collateral + direction*size*(p - entry) = size*p*mmr - cum
    const p = (collateral - direction * size * entryPrice + tier.cum) / (size * tier.mmr - direction * size);
    const notional = size * p;
    if (p > 0 && notional > lower - 1e-6 && notional <= tier.upTo + 1e-6) return p;
    lower = tier.upTo;
  }
  return null;
}
