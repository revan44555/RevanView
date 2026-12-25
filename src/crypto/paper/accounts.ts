/** Several demo accounts, each saved on its own. The session sees only the active one. */
import { emptyState } from "../core/engine.ts";
import type { EngineState } from "../core/types.ts";
import { parseState, STATE_KEY, type StateStore } from "./storage.ts";

export const BOOK_KEY = "revanview:crypto-accounts";
/** The single account of earlier versions keeps its id and its storage key. */
export const FIRST_ACCOUNT_ID = "00000000-0000-4000-8000-000000000001";

export interface AccountMeta {
  id: string;
  name: string;
  createdAt: number;
}

interface Registry {
  accounts: AccountMeta[];
  active: string | null;
}

export interface AccountBook extends StateStore {
  list(): AccountMeta[];
  /** The account the last load() returned, which is the one save() writes. */
  current(): string | null;
  peek(id: string): EngineState;
  create(name: string, state: EngineState): string;
  select(id: string): void;
  remove(id: string): void;
}

const keyOf = (id: string) => (id === FIRST_ACCOUNT_ID ? STATE_KEY : `${STATE_KEY}:${id}`);

const used = (s: EngineState) =>
  s.trades.length + s.done.length + s.orders.length + Object.keys(s.positions).length > 0;

export function browserAccounts(storage: Storage | undefined = typeof localStorage === "undefined" ? undefined : localStorage): AccountBook {
  // Kept alongside storage so private mode and a full quota still work for this visit.
  const memory = new Map<string, string>();
  const read = (key: string): string | null => {
    try {
      return storage ? storage.getItem(key) : (memory.get(key) ?? null);
    } catch {
      return memory.get(key) ?? null;
    }
  };
  const write = (key: string, value: string | null) => {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
    try {
      if (value === null) storage?.removeItem(key);
      else storage?.setItem(key, value);
    } catch (error) {
      console.warn("[crypto] Could not save the account:", error);
    }
  };

  const registry = (): Registry => {
    try {
      const saved = JSON.parse(read(BOOK_KEY) ?? "null") as Registry | null;
      if (saved && Array.isArray(saved.accounts)) return saved;
    } catch {
      /* rebuilt below */
    }
    // First visit of this version: keep an account that was traded on, drop an untouched one.
    const old = read(STATE_KEY);
    const keep = old !== null && used(parseState(old));
    const fresh: Registry = keep
      ? { accounts: [{ id: FIRST_ACCOUNT_ID, name: "Hesap 1", createdAt: Date.now() }], active: FIRST_ACCOUNT_ID }
      : { accounts: [], active: null };
    write(BOOK_KEY, JSON.stringify(fresh));
    return fresh;
  };
  const store = (next: Registry) => write(BOOK_KEY, JSON.stringify(next));

  let loaded: string | null = null;
  const peek = (id: string) => parseState(read(keyOf(id)));

  return {
    list: () => registry().accounts,
    current: () => loaded,
    peek,
    load() {
      loaded = registry().active;
      return loaded ? peek(loaded) : emptyState(0);
    },
    save(state) {
      // Never into another account: a switch in a second tab must not move money.
      if (loaded && registry().accounts.some((a) => a.id === loaded)) write(keyOf(loaded), JSON.stringify(state));
    },
    create(name, state) {
      const book = registry();
      const id = crypto.randomUUID();
      write(keyOf(id), JSON.stringify(state));
      store({ accounts: [...book.accounts, { id, name, createdAt: Date.now() }], active: id });
      return id;
    },
    select(id) {
      const book = registry();
      if (book.accounts.some((a) => a.id === id)) store({ ...book, active: id });
    },
    remove(id) {
      const book = registry();
      const accounts = book.accounts.filter((a) => a.id !== id);
      store({ accounts, active: book.active === id ? (accounts[0]?.id ?? null) : book.active });
      write(keyOf(id), null);
    },
    onExternalChange(handler) {
      if (typeof window === "undefined") return () => {};
      const listener = (event: StorageEvent) => {
        if (event.key === BOOK_KEY || (loaded && event.key === keyOf(loaded))) handler();
      };
      window.addEventListener("storage", listener);
      return () => window.removeEventListener("storage", listener);
    },
  };
}
