/** Saving the account. Replace with IndexedDB or a server by implementing StateStore. */
import { emptyState, STATE_VERSION } from "../core/engine.ts";
import type { EngineState } from "../core/types.ts";

export const STATE_KEY = "revanview:crypto-account";

export interface StateStore {
  load(): EngineState;
  save(state: EngineState): void;
  /** With several accounts: the one loaded, or null when there is none. */
  current?(): string | null;
  /** Called when another tab saved. */
  onExternalChange(handler: () => void): () => void;
}

/** version → upgrade to version + 1. Add one whenever STATE_VERSION grows. */
const MIGRATIONS: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {};

export function parseState(raw: string | null): EngineState {
  if (!raw) return emptyState();
  try {
    let data = JSON.parse(raw) as Record<string, unknown>;
    while (typeof data.version === "number" && data.version < STATE_VERSION && MIGRATIONS[data.version]) {
      data = MIGRATIONS[data.version]!(data);
    }
    if (data.version !== STATE_VERSION || !Number.isFinite(data.wallet) || !Array.isArray(data.orders)) return emptyState();
    return { ...emptyState(), ...(data as unknown as EngineState) };
  } catch {
    return emptyState();
  }
}

export function browserStore(storage: Storage | undefined = typeof localStorage === "undefined" ? undefined : localStorage): StateStore {
  return {
    load() {
      try {
        return parseState(storage?.getItem(STATE_KEY) ?? null);
      } catch {
        return emptyState();
      }
    },
    save(state) {
      try {
        storage?.setItem(STATE_KEY, JSON.stringify(state));
      } catch (error) {
        console.warn("[crypto] Could not save the account:", error);
      }
    },
    onExternalChange(handler) {
      if (typeof window === "undefined") return () => {};
      const listener = (event: StorageEvent) => {
        if (event.key === STATE_KEY) handler();
      };
      window.addEventListener("storage", listener);
      return () => window.removeEventListener("storage", listener);
    },
  };
}

/** Resolves leadership to one open tab at a time; alone where locks are missing. */
export function electLeader(onElected: () => void): () => void {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) {
    onElected();
    return () => {};
  }
  let release = () => {};
  const abort = new AbortController();
  locks
    .request("revanview-crypto-engine", { signal: abort.signal }, () => {
      onElected();
      return new Promise<void>((resolve) => (release = resolve));
    })
    .catch(() => {});
  return () => {
    abort.abort();
    release();
  };
}
