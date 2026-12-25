import { create } from "zustand";
import { safeStorage } from "../../lib/safe-storage.ts";

/** A list the user named, holding its own pairs. */
export interface Watchlist {
  id: string;
  name: string;
  symbols: string[];
}

interface Saved {
  lists: Watchlist[];
  /** Pairs taken off the "Tümü" list; they stay loaded, just not shown. */
  hidden: string[];
  /** Pairs kept at the top of every list that shows them. */
  pinned: string[];
  /** The open tab; null is "Tümü". */
  active: string | null;
}

interface WatchlistStore extends Saved {
  create(name: string): void;
  remove(id: string): void;
  open(id: string | null): void;
  togglePin(symbol: string): void;
  /** Puts a pair on the open tab, or takes it off. */
  setShown(symbol: string, show: boolean): void;
}

const KEY = "rv-watchlists";

/** Loaded and searchable, but not on "Tümü" until the user adds them with "+". */
const NOT_LISTED = [
  "TRX", "TON", "AVAX", "LINK", "DOT", "LTC", "BCH", "SUI", "NEAR", "APT", "ARB", "OP", "ATOM", "UNI", "AAVE",
  "INJ", "FIL", "ETC", "ICP", "HBAR", "XLM", "1000SHIB", "1000PEPE",
].map((base) => `${base}USDT`);

function read(): Saved {
  try {
    const saved = JSON.parse(safeStorage.getItem(KEY) ?? "null") as (Partial<Saved> & { trimmed?: boolean }) | null;
    const hidden = Array.isArray(saved?.hidden) ? saved.hidden : [];
    return {
      lists: Array.isArray(saved?.lists) ? saved.lists : [],
      // Lists saved before "Tümü" was trimmed get the short list once.
      hidden: saved?.trimmed ? hidden : [...new Set([...hidden, ...NOT_LISTED])],
      active: typeof saved?.active === "string" ? saved.active : null,
      pinned: Array.isArray(saved?.pinned) ? saved.pinned : [],
    };
  } catch {
    return { lists: [], hidden: NOT_LISTED, pinned: [], active: null };
  }
}

export const useWatchlists = create<WatchlistStore>((set, get) => {
  const save = (patch: Partial<Saved>) => {
    set(patch);
    const { lists, hidden, pinned, active } = get();
    safeStorage.setItem(KEY, JSON.stringify({ lists, hidden, pinned, active, trimmed: true }));
  };
  return {
    ...read(),
    create: (name) => {
      const trimmed = name.trim().slice(0, 24);
      if (!trimmed) return;
      const list = { id: `l${Date.now().toString(36)}${get().lists.length}`, name: trimmed, symbols: [] };
      save({ lists: [...get().lists, list], active: list.id });
    },
    remove: (id) => save({ lists: get().lists.filter((l) => l.id !== id), active: null }),
    open: (active) => save({ active }),
    togglePin: (symbol) => {
      const { pinned } = get();
      save({ pinned: pinned.includes(symbol) ? pinned.filter((s) => s !== symbol) : [...pinned, symbol] });
    },
    setShown: (symbol, show) => {
      const { active, lists, hidden } = get();
      if (active === null) {
        save({ hidden: show ? hidden.filter((s) => s !== symbol) : [...new Set([...hidden, symbol])] });
        return;
      }
      save({
        lists: lists.map((l) =>
          l.id !== active ? l : { ...l, symbols: show ? [...new Set([...l.symbols, symbol])] : l.symbols.filter((s) => s !== symbol) },
        ),
      });
    },
  };
});
