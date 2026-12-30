/**
 * The live build used to call pairs BTCUSD; they are USDT pairs and are now
 * named that way. Rewrites what this browser saved under the old names, once.
 */
const OLD_NAME = /(?<![A-Z0-9])(BTC|ETH|SOL|BNB|XRP|ADA|DOGE)USD(?![A-Z0-9_])/g;
const DONE = "rv-usdt-names";

export function migrateToUsdtNames(storage: Storage): void {
  if (storage.getItem(DONE)) return;
  for (const key of Array.from({ length: storage.length }, (_, i) => storage.key(i)!)) {
    const value = storage.getItem(key) ?? "";
    const nextKey = key.replace(OLD_NAME, "$1USDT");
    const nextValue = value.replace(OLD_NAME, "$1USDT");
    if (nextKey !== key) storage.removeItem(key);
    if (nextKey !== key || nextValue !== value) storage.setItem(nextKey, nextValue);
  }
  storage.setItem(DONE, "1");
}

/** Futures lists the cheapest coins per thousand, under another name. */
const THOUSANDS = /(?<![A-Z0-9])(PEPE|SHIB)USDT(?![A-Z0-9.])/g;

export function migrateToFuturesNames(storage: Storage): void {
  for (const key of ["rv-watchlists", "rv-custom-pairs"]) {
    const value = storage.getItem(key);
    const next = value?.replace(THOUSANDS, "1000$1USDT");
    if (next != null && next !== value) storage.setItem(key, next);
  }
}

// Runs on import: it has to happen before the paper engine reads its saved state.
if (import.meta.env.VITE_ADAPTER === "binance") {
  try {
    migrateToUsdtNames(window.localStorage);
    migrateToFuturesNames(window.localStorage);
  } catch {
    // Storage is unavailable or full: the app starts with what it can read.
  }
}
