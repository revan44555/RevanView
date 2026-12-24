/**
 * Behaviour of each order type. Adding a type means adding one entry here; the
 * engine asks these three questions and nothing else.
 */
import { CryptoError, type EngineOrder, type MarketPrices, type OrderRequest, type OrderType } from "./types.ts";

export type Execution =
  /** Trade now at `price`. */
  | { kind: "fill"; price: number; maker: boolean }
  /** Rest on the book until triggered. */
  | { kind: "rest" }
  /** Change the order and evaluate it again (a stop-limit becoming a limit). */
  | { kind: "become"; type: OrderType };

export interface OrderBehaviour {
  /** Which prices the request must carry. */
  needs: ReadonlyArray<"price" | "stopPrice">;
  /** Price level that wakes a resting order, if any. */
  level(order: EngineOrder): number | undefined;
  onSubmit(order: OrderRequest, market: MarketPrices): Execution;
  onPrice(order: EngineOrder, market: MarketPrices): Execution;
}

const REST: Execution = { kind: "rest" };
const taker = (order: OrderRequest, m: MarketPrices): Execution => ({ kind: "fill", price: order.side === "BUY" ? m.ask : m.bid, maker: false });
/**
 * A triggered order trades at the book or at the print that woke it, whichever is
 * worse: the two arrive on separate streams and the book can lag a fast move.
 */
const triggered = (order: EngineOrder, m: MarketPrices): Execution => ({
  kind: "fill",
  price: order.side === "BUY" ? Math.max(m.ask, m.last) : Math.min(m.bid, m.last),
  maker: false,
});
/** Buy stops and sell take-profits wake on the way up; the other two on the way down. */
const reached = (up: boolean, price: number, level: number) => (up ? price >= level : price <= level);

function rejectIfTriggered(order: OrderRequest, market: MarketPrices, up: boolean): void {
  if (reached(up, market.last, order.stopPrice!)) {
    throw new CryptoError("WOULD_TRIGGER", `Trigger price must be ${up ? "above" : "below"} the market (${market.last})`);
  }
}

export const ORDER_BEHAVIOURS: Record<OrderType, OrderBehaviour> = {
  MARKET: {
    needs: [],
    level: () => undefined,
    onSubmit: taker,
    onPrice: taker,
  },
  LIMIT: {
    needs: ["price"],
    level: (o) => o.price,
    onSubmit(order, market) {
      const crosses = order.side === "BUY" ? order.price! >= market.ask : order.price! <= market.bid;
      if (!crosses) return REST;
      if (order.postOnly) throw new CryptoError("POST_ONLY", "A post-only order would have traded immediately");
      return taker(order, market);
    },
    // A resting limit is filled at its own price, however far the market jumped.
    onPrice: (o, m) => (reached(o.side === "SELL", m.last, o.price!) ? { kind: "fill", price: o.price!, maker: true } : REST),
  },
  STOP_MARKET: {
    needs: ["stopPrice"],
    level: (o) => o.stopPrice,
    onSubmit(order, market) {
      rejectIfTriggered(order, market, order.side === "BUY");
      return REST;
    },
    onPrice: (o, m) => (reached(o.side === "BUY", m.last, o.stopPrice!) ? triggered(o, m) : REST),
  },
  TAKE_PROFIT_MARKET: {
    needs: ["stopPrice"],
    level: (o) => o.stopPrice,
    onSubmit(order, market) {
      rejectIfTriggered(order, market, order.side === "SELL");
      return REST;
    },
    onPrice: (o, m) => (reached(o.side === "SELL", m.last, o.stopPrice!) ? triggered(o, m) : REST),
  },
  STOP_LIMIT: {
    needs: ["price", "stopPrice"],
    level: (o) => o.stopPrice,
    onSubmit(order, market) {
      rejectIfTriggered(order, market, order.side === "BUY");
      return REST;
    },
    onPrice: (o, m) => (reached(o.side === "BUY", m.last, o.stopPrice!) ? { kind: "become", type: "LIMIT" } : REST),
  },
};
