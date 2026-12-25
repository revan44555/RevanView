/**
 * The running paper account: live prices into the engine, the account on disk,
 * and whatever happened while the app was not looking.
 */
import { Engine, emptyState, STARTING_BALANCE } from "../core/engine.ts";
import { CryptoError, type EngineEvent, type EngineState, type Instrument } from "../core/types.ts";
import type { FundingEvent, Kline, MarketSource, SourceState, StreamEvent } from "../data/source.ts";
import { browserStore, electLeader, type StateStore } from "./storage.ts";

const MINUTE = 60_000;
const CATCH_UP_LIMIT = 7 * 24 * 60 * MINUTE;
const SAVE_EVERY = 5_000;

export interface SessionOptions {
  source: MarketSource;
  /** Symbols the user can see; they get quotes. */
  symbols: string[];
  store?: StateStore;
  now?: () => number;
  elect?: typeof electLeader;
}

export interface Session {
  readonly engine: Engine;
  instrument(symbol: string): Instrument | undefined;
  instruments(): Instrument[];
  symbols(): string[];
  addSymbol(symbol: string): void;
  start(): void;
  stop(): void;
  subscribe(listener: (event: EngineEvent) => void): () => void;
  /** Another tab changed the account; `before` is what this tab had. */
  onReload(listener: (before: EngineState) => void): () => void;
  onStream(listener: (event: StreamEvent) => void): () => void;
  onState(listener: (state: SourceState) => void): () => void;
  state(): SourceState;
  watchCandles(symbol: string, timeframe: string): () => void;
  /** Run a change against the freshest saved state and persist the result. */
  command<T>(run: (engine: Engine) => T): T;
  reset(): void;
  /** Change which account is active; `apply` does it in the store. */
  switchAccount(apply: () => void): void;
  /** Settles when the latest catch-up is done. */
  synced(): Promise<void>;
}

export async function createSession(options: SessionOptions): Promise<Session> {
  const { source } = options;
  const store = options.store ?? browserStore();
  const now = options.now ?? Date.now;
  const byName = new Map((await source.instruments()).map((i) => [i.symbol, i]));
  const visible = new Set(options.symbols.filter((s) => byName.has(s)));
  const listeners = new Set<(event: EngineEvent) => void>();
  const streamListeners = new Set<(event: StreamEvent) => void>();
  const reloadListeners = new Set<(before: EngineState) => void>();
  const stateListeners = new Set<(state: SourceState) => void>();
  const candles = new Map<string, { symbol: string; timeframe: string; users: number }>();
  const nextFunding = new Map<string, { at: number; rate: number; mark: number }>();

  const engine = new Engine({ instrument: (s) => byName.get(s), now }, store.load());
  engine.passive = true;
  let leader = false;
  let syncing: Promise<void> | null = null;
  let connection: SourceState = "disconnected";
  let started = false;
  let lastSaved = 0;
  let stopElection = () => {};
  let stopWatching = () => {};
  // The saved account changed while history was being replayed into the old one.
  let stale = false;

  const save = () => {
    lastSaved = now();
    store.save(engine.state);
  };

  const exposed = (): string[] => [...new Set([...Object.keys(engine.state.positions), ...engine.state.orders.map((o) => o.symbol)])];

  let wanted = "";
  const resubscribe = () => {
    if (!started) return;
    const held = exposed().filter((s) => byName.has(s));
    const next = {
      quotes: [...new Set([...visible, ...held])],
      // The charted symbols too: every trade moves the live candle.
      trades: [...new Set([...held, ...[...candles.values()].map((c) => c.symbol)])],
      candles: [...candles.values()].map(({ symbol, timeframe }) => ({ symbol, timeframe })),
    };
    const key = JSON.stringify(next);
    if (key !== wanted) {
      wanted = key;
      source.want(next);
    }
  };

  engine.subscribe((event) => {
    for (const listener of [...listeners]) listener(event);
  });

  /** Replay everything since the engine last saw each exposed symbol. */
  const catchUp = async (): Promise<void> => {
    const until = now();
    const account = engine.state;
    const steps: Array<{ time: number; symbol: string; bar?: Kline; funding?: FundingEvent }> = [];
    for (const symbol of exposed()) {
      const seen = engine.state.seenAt[symbol];
      if (!byName.has(symbol) || !seen || until - seen < MINUTE) continue;
      // Start at the next whole minute: the earlier part of this one was seen.
      const from = Math.max(Math.ceil(seen / MINUTE) * MINUTE, until - CATCH_UP_LIMIT);
      const [bars, funding] = await Promise.all([
        source.candles({ symbol, timeframe: "1m", from, to: until }),
        source.fundingHistory(symbol, seen, until),
      ]);
      for (const bar of bars) steps.push({ time: bar.time, symbol, bar });
      for (const f of funding) steps.push({ time: f.time, symbol, funding: f });
    }
    if (engine.state !== account) return;
    // In time order across symbols, because cross margin links them.
    steps.sort((a, b) => a.time - b.time);
    engine.passive = false;
    for (const { symbol, bar, funding } of steps) {
      if (bar) engine.bar(symbol, bar);
      else if (funding) engine.applyFunding(symbol, funding.rate, funding.time, funding.mark);
    }
    for (const symbol of exposed()) engine.state.seenAt[symbol] = until;
    save();
  };

  /** Catch up, then let live prices act. Retries until the history arrives. */
  const goLive = () => {
    if (!leader || !started || syncing) return;
    engine.passive = true;
    engine.state = store.load();
    // With no gap to replay (a new account, a quick switch) there is nothing to wait for.
    const gap = exposed().some((symbol) => byName.has(symbol) && now() - (engine.state.seenAt[symbol] ?? now()) >= MINUTE);
    if (!gap) {
      engine.passive = false;
      for (const symbol of exposed()) engine.state.seenAt[symbol] = now();
      save();
      resubscribe();
      return;
    }
    let retry: ReturnType<typeof setTimeout>;
    syncing = new Promise<void>((resolve) => {
      const attempt = () => {
        if (!started) return resolve();
        catchUp().then(resolve, (error: unknown) => {
          console.warn("[crypto] Catch-up failed, retrying:", error);
          engine.passive = true;
          clearTimeout(retry);
          retry = setTimeout(attempt, 5_000);
        });
      };
      attempt();
    }).finally(() => {
      syncing = null;
      resubscribe();
      if (stale) {
        stale = false;
        goLive();
      }
    });
  };

  const onEvent = (event: StreamEvent) => {
    for (const listener of [...streamListeners]) listener(event);
    if (event.type === "kline" || !byName.has(event.symbol)) return;
    // While history is being replayed, live prices would act out of order.
    if (syncing) return;
    const held = event.symbol in engine.state.positions || engine.state.orders.some((o) => o.symbol === event.symbol);
    if (leader && held) engine.state.seenAt[event.symbol] = now();
    if (event.type === "quote") {
      // Without a trade stream the middle of the book is the last price.
      const traded = held || [...candles.values()].some((c) => c.symbol === event.symbol);
      engine.update(event.symbol, { bid: event.bid, ask: event.ask, ...(traded ? {} : { last: (event.bid + event.ask) / 2 }) });
    } else if (event.type === "trade") {
      engine.update(event.symbol, { last: event.price });
    } else {
      const due = nextFunding.get(event.symbol);
      if (leader && due && event.nextFundingAt > due.at) engine.applyFunding(event.symbol, due.rate, due.at, due.mark);
      nextFunding.set(event.symbol, { at: event.nextFundingAt, rate: event.fundingRate, mark: event.price });
      engine.update(event.symbol, { mark: event.price });
    }
    if (leader && now() - lastSaved >= SAVE_EVERY && exposed().length) save();
  };

  // Anything the engine does on its own (a trigger, a liquidation) is saved at once.
  let saveQueued = false;
  listeners.add(() => {
    if (saveQueued || !leader || engine.passive) return;
    saveQueued = true;
    queueMicrotask(() => {
      saveQueued = false;
      save();
      resubscribe();
    });
  });

  return {
    engine,
    instrument: (symbol) => byName.get(symbol),
    instruments: () => [...byName.values()],
    symbols: () => [...visible],
    addSymbol(symbol) {
      if (!byName.has(symbol)) throw new CryptoError("UNKNOWN_SYMBOL", `${symbol} is not a tradable USDT perpetual`);
      visible.add(symbol);
      resubscribe();
    },
    start() {
      if (started) return;
      started = true;
      wanted = "";
      let wasDown = false;
      source.connect(onEvent, (state) => {
        connection = state;
        for (const listener of [...stateListeners]) listener(state);
        if (state === "reconnecting") wasDown = true;
        // Prices moved while the connection was down.
        if (state === "connected" && wasDown) {
          wasDown = false;
          goLive();
        }
      });
      resubscribe();
      stopElection = (options.elect ?? electLeader)(() => {
        leader = true;
        goLive();
      });
      stopWatching = store.onExternalChange(() => {
        const before = engine.state;
        const held = store.current?.();
        engine.state = store.load();
        if (syncing) stale = true;
        // The other tab switched accounts: this one has to catch the new one up.
        else if (store.current && store.current() !== held) goLive();
        resubscribe();
        for (const listener of [...reloadListeners]) listener(before);
      });
    },
    stop() {
      if (!started) return;
      if (leader && !syncing) save();
      started = leader = false;
      engine.passive = true;
      stopElection();
      stopWatching();
      source.disconnect();
      connection = "disconnected";
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onReload(listener) {
      reloadListeners.add(listener);
      return () => reloadListeners.delete(listener);
    },
    onStream(listener) {
      streamListeners.add(listener);
      return () => streamListeners.delete(listener);
    },
    onState(listener) {
      stateListeners.add(listener);
      listener(connection);
      return () => stateListeners.delete(listener);
    },
    state: () => connection,
    watchCandles(symbol, timeframe) {
      const key = `${symbol}:${timeframe}`;
      const entry = candles.get(key) ?? { symbol, timeframe, users: 0 };
      entry.users += 1;
      candles.set(key, entry);
      resubscribe();
      return () => {
        entry.users -= 1;
        if (entry.users <= 0) candles.delete(key);
        resubscribe();
      };
    },
    command(run) {
      if (syncing) throw new CryptoError("SYNCING", "Hesap güncelleniyor, birkaç saniye sonra tekrar deneyin");
      // Prices are stale until the gap has been replayed.
      if (connection === "reconnecting") throw new CryptoError("OFFLINE", "Bağlantı koptu, yeniden bağlanınca tekrar deneyin");
      const prices = engine.passive;
      // Another tab may have saved since we last looked.
      engine.state = store.load();
      if (store.current && !store.current()) {
        engine.passive = prices;
        throw new CryptoError("NO_ACCOUNT", "Demo hesabınız yok");
      }
      engine.passive = false;
      try {
        const result = run(engine);
        for (const symbol of exposed()) engine.state.seenAt[symbol] = now();
        return result;
      } finally {
        engine.passive = prices;
        save();
        resubscribe();
      }
    },
    reset() {
      const { startingBalance, defaults } = engine.state;
      engine.state = { ...emptyState(startingBalance ?? STARTING_BALANCE), startingBalance, defaults };
      save();
      resubscribe();
    },
    switchAccount(apply) {
      if (syncing) throw new CryptoError("SYNCING", "Hesap güncelleniyor, birkaç saniye sonra tekrar deneyin");
      if (leader) save();
      apply();
      engine.state = store.load();
      if (leader) goLive();
      else resubscribe();
    },
    synced: () => syncing ?? Promise.resolve(),
  };
}
