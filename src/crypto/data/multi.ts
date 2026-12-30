/**
 * The three Binance markets behind one source: each call goes to the market the
 * symbol names. USDT-M is the base; the others may fail without stopping it.
 */
import type { Kline, MarketSource, SourceState, Subscription } from "./source.ts";
import { marketOf, type Market } from "../markets.ts";

const EXTRA: Market[] = ["spot", "coinm"];

export function combineMarkets(sources: Record<Market, MarketSource>): MarketSource {
  const all: Market[] = ["usdm", ...EXTRA];
  const of = (symbol: string) => sources[marketOf(symbol)];
  /** Extra markets with something subscribed; only they can report trouble. */
  const inUse = new Set<Market>();
  const states = new Map<Market, SourceState>();
  let report: ((state: SourceState) => void) | null = null;

  const announce = () => {
    const base = states.get("usdm") ?? "connecting";
    const down = EXTRA.some((m) => inUse.has(m) && states.get(m) === "reconnecting");
    report?.(down ? "reconnecting" : base);
  };

  /** Run on every market, keeping what the optional ones could deliver. */
  const gather = async <T>(run: (source: MarketSource, market: Market) => Promise<T[]>): Promise<T[]> => {
    const results = await Promise.all(
      all.map((m) => (m === "usdm" ? run(sources[m], m) : run(sources[m], m).catch(() => [] as T[]))),
    );
    return results.flat();
  };

  return {
    instruments: () => gather((source) => source.instruments()),
    candles: (query): Promise<Kline[]> => of(query.symbol).candles(query),
    tickers: () => gather((source) => source.tickers()),
    quotes: (symbols) =>
      gather((source, market) => {
        const own = symbols.filter((s) => marketOf(s) === market);
        return own.length ? source.quotes(own) : Promise.resolve([]);
      }),
    fundingHistory: (symbol, from, to) => of(symbol).fundingHistory(symbol, from, to),
    info: async (symbol) => (await of(symbol).info?.(symbol)) ?? {},

    connect(onEvent, onState) {
      report = onState;
      for (const market of all) {
        sources[market].connect(onEvent, (state) => {
          states.set(market, state);
          announce();
        });
      }
    },

    want(next: Subscription) {
      for (const market of all) {
        const mine = <T extends { symbol: string }>(list: readonly T[]) => list.filter((c) => marketOf(c.symbol) === market);
        const part: Subscription = {
          quotes: next.quotes.filter((s) => marketOf(s) === market),
          trades: next.trades.filter((s) => marketOf(s) === market),
          candles: mine(next.candles),
        };
        if (market !== "usdm") {
          if (part.quotes.length + part.trades.length + part.candles.length) inUse.add(market);
          else {
            inUse.delete(market);
            states.delete(market);
          }
        }
        sources[market].want(part);
      }
    },

    disconnect() {
      report = null;
      states.clear();
      for (const market of all) sources[market].disconnect();
    },
  };
}
