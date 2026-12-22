import { uid } from "../../lib/uid.ts";
import { AccountSchema, ClosedPositionSchema, FillSchema, OrderSchema, PositionSchema } from "../schemas.ts";
import type { Account, ClosedPosition, Fill, Order, Position, Symbol } from "../schemas.ts";
import { DEMO_CHANNELS, publish } from "./bus.ts";
import { getDemoSymbol } from "./instruments.ts";

/**
 * In-browser paper-trading engine. The single source of truth for the demo
 * account, positions and orders.
 *
 * Order lifecycle mirrors a real broker:
 *   MARKET        fills immediately at the current bid/ask mid.
 *   LIMIT / STOP  rest as PENDING until a tick crosses their trigger price,
 *                 then fill (limits at their price or better, stops at the
 *                 market price that triggered them, i.e. with slippage).
 *
 * Positions are marked to market on every tick and stop-loss / take-profit are
 * evaluated there. Demo state is persisted locally in the current browser
 * profile; it is not synchronized across devices or backed by a server.
 */

const STARTING_BALANCE = 100_000;
const DEFAULT_LEVERAGE = 100;
/** Guard against absurd input (fat-finger, scripted abuse) opening 1e308 lots. */
const MAX_QUANTITY = 1_000_000;

/** Engine rejections carry a stable `code` so callers can branch without string matching. */
export class EngineError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "EngineError";
    this.code = code;
  }
}

const account: Account = {
  id: uid(),
  userId: "demo-user",
  templateId: "demo",
  label: "Demo Account",
  status: "ACTIVE",
  balance: STARTING_BALANCE,
  equity: STARTING_BALANCE,
  margin: 0,
  freeMargin: STARTING_BALANCE,
  phase: "LIVE",
  startDate: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  isHftMode: false,
  template: { name: "Demo Account", startingBalance: STARTING_BALANCE, instrumentType: "CRYPTO" },
};

const positions: Position[] = [];
const orders: Order[] = [];
const closed: ClosedPosition[] = [];
const fills: Fill[] = [];
const lastPrice = new Map<string, number>();

const DEMO_STORAGE_KEY = "revanview:paper-trading:v1";
const TAKER_FEE_RATE = 0.0005;
const MAKER_FEE_RATE = 0.0002;
const MARKET_SPREAD_BPS = 2;
const MARKET_SLIPPAGE_BPS = 3;
const MAINTENANCE_MARGIN_RATE = 0.005;
let lastPersistedAt = 0;

type PersistedDemoState = {
  version: 1;
  account: Account;
  positions: Position[];
  orders: Order[];
  closed: ClosedPosition[];
  fills: Fill[];
  lastPrice: [string, number][];
};

function persistDemoState(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify({
      version: 1, account, positions, orders, closed, fills,
      lastPrice: [...lastPrice.entries()],
    } satisfies PersistedDemoState));
    lastPersistedAt = Date.now();
  } catch (error) {
    console.warn("[demo] Could not persist paper-trading state:", error);
  }
}

function restoreDemoState(): void {
  if (typeof localStorage === "undefined") return;
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Partial<PersistedDemoState>;
    if (saved.version !== 1 || !Array.isArray(saved.positions) ||
        !Array.isArray(saved.orders) || !Array.isArray(saved.closed) ||
        !Array.isArray(saved.fills) || !Array.isArray(saved.lastPrice)) return;
    const parsedAccount = AccountSchema.safeParse(saved.account);
    if (!parsedAccount.success) return;
    const restoredPositions = saved.positions.flatMap((item) => {
      const parsed = PositionSchema.safeParse(item);
      return parsed.success && parsed.data.accountId === parsedAccount.data.id ? [parsed.data] : [];
    });
    const restoredOrders = saved.orders.flatMap((item) => {
      const parsed = OrderSchema.safeParse(item);
      return parsed.success && parsed.data.accountId === parsedAccount.data.id ? [parsed.data] : [];
    });
    const restoredClosed = saved.closed.flatMap((item) => {
      const parsed = ClosedPositionSchema.safeParse(item);
      return parsed.success && parsed.data.accountId === parsedAccount.data.id ? [parsed.data] : [];
    });
    const restoredFills = saved.fills.flatMap((item) => {
      const parsed = FillSchema.safeParse(item);
      return parsed.success && parsed.data.accountId === parsedAccount.data.id ? [parsed.data] : [];
    });
    Object.assign(account, parsedAccount.data);
    positions.push(...restoredPositions);
    orders.push(...restoredOrders);
    closed.push(...restoredClosed);
    fills.push(...restoredFills);
    for (const entry of saved.lastPrice) {
      if (Array.isArray(entry) && typeof entry[0] === "string" &&
          typeof entry[1] === "number" && Number.isFinite(entry[1])) lastPrice.set(entry[0], entry[1]);
    }
    recomputeEquity();
  } catch (error) {
    console.warn("[demo] Ignoring invalid persisted paper-trading state:", error);
  }
}

// ── Numeric helpers ───────────────────────────────────────────────────────

/** Round money to cents so repeated adds don't drift into 0.30000000000000004. */
function money(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Snap a price to the instrument's tick size (avoids un-representable prices). */
function toTick(price: number, tickSize: number): number {
  if (!Number.isFinite(tickSize) || tickSize <= 0) return price;
  const snapped = Math.round(price / tickSize) * tickSize;
  // Tick sizes are decimal (0.01, 0.0001); re-round to kill FP dust.
  const decimals = Math.min(10, Math.max(0, Math.ceil(-Math.log10(tickSize))));
  return Number(snapped.toFixed(decimals));
}

// ── Read models (always copies — callers must not mutate engine state) ────

export function getAccount(): Account {
  return { ...account };
}
export function getAccounts(): Account[] {
  return [getAccount()];
}
export function getPositions(): Position[] {
  return positions.map((p) => ({ ...p }));
}
export function getOrders(): Order[] {
  return orders.map((o) => ({ ...o }));
}
export function getClosedPositions(): ClosedPosition[] {
  return closed.map((c) => ({ ...c }));
}
export function getFills(): Fill[] {
  return fills.map((f) => ({ ...f }));
}
export function getLastPrice(symbol: string): number {
  return lastPrice.get(symbol) ?? 0;
}

export function getClosedPositionsSummary(): {
  realizedPnl: number;
  trades: number;
  wins: number;
  losses: number;
} {
  let realizedPnl = 0;
  let wins = 0;
  let losses = 0;
  for (const c of closed) {
    const netPnl = c.realizedPnl - c.commission;
    realizedPnl += netPnl;
    if (netPnl > 0) wins += 1;
    else if (netPnl < 0) losses += 1;
  }
  return { realizedPnl: money(realizedPnl), trades: closed.length, wins, losses };
}

// ── Validation ────────────────────────────────────────────────────────────

function requireSymbol(name: string): Symbol {
  const symbol = getDemoSymbol(name);
  if (!symbol) throw new EngineError("UNKNOWN_SYMBOL", `Unknown symbol: ${name}`);
  return symbol;
}

function requireQuantity(quantity: number): number {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new EngineError("INVALID_QUANTITY", "Quantity must be a positive number");
  }
  if (quantity > MAX_QUANTITY) {
    throw new EngineError("INVALID_QUANTITY", `Quantity exceeds the ${MAX_QUANTITY} limit`);
  }
  return quantity;
}

function requirePrice(price: number | undefined, label: string): number {
  if (price == null || !Number.isFinite(price) || price <= 0) {
    throw new EngineError("INVALID_PRICE", `${label} must be a positive number`);
  }
  return price;
}

function requireMarketPrice(symbolName: string): number {
  const price = lastPrice.get(symbolName);
  if (price == null || !Number.isFinite(price) || price <= 0) {
    throw new EngineError(
      "NO_MARKET_PRICE",
      `No price for ${symbolName} yet — wait for the feed to connect`,
    );
  }
  return price;
}

/**
 * A take-profit must sit beyond the reference price in the profitable
 * direction and a stop-loss behind it, otherwise the position would close on
 * the very next tick.
 */
function validateProtection(
  side: "BUY" | "SELL",
  reference: number,
  takeProfit?: number | null,
  stopLoss?: number | null,
): void {
  const isLong = side === "BUY";
  if (takeProfit != null) {
    if (!Number.isFinite(takeProfit) || takeProfit <= 0) {
      throw new EngineError("INVALID_PRICE", "Take-profit must be a positive number");
    }
    if (isLong ? takeProfit <= reference : takeProfit >= reference) {
      throw new EngineError(
        "INVALID_TAKE_PROFIT",
        `Take-profit must be ${isLong ? "above" : "below"} ${reference}`,
      );
    }
  }
  if (stopLoss != null) {
    if (!Number.isFinite(stopLoss) || stopLoss <= 0) {
      throw new EngineError("INVALID_PRICE", "Stop-loss must be a positive number");
    }
    if (isLong ? stopLoss >= reference : stopLoss <= reference) {
      throw new EngineError(
        "INVALID_STOP_LOSS",
        `Stop-loss must be ${isLong ? "below" : "above"} ${reference}`,
      );
    }
  }
}

// ── Account maths ─────────────────────────────────────────────────────────

function notional(symbol: string, qty: number, price: number): number {
  const contractSize = getDemoSymbol(symbol)?.contractSize ?? 1;
  return price * qty * contractSize;
}

function marginFor(symbol: string, qty: number, price: number): number {
  return notional(symbol, qty, price) / DEFAULT_LEVERAGE;
}

function reservedMarginForOrder(order: Order): number {
  const reference = order.price ?? order.stopPrice ?? lastPrice.get(order.symbolName) ?? 0;
  if (!(reference > 0)) return 0;
  const rate = order.type === "LIMIT" ? MAKER_FEE_RATE : TAKER_FEE_RATE;
  return marginFor(order.symbolName, order.quantity, reference) +
    feeFor(order.symbolName, order.quantity, reference, rate);
}

function pendingMargin(): number {
  return orders.reduce(
    (total, order) => total + (order.status === "PENDING" ? reservedMarginForOrder(order) : 0),
    0,
  );
}

function marketFillPrice(side: "BUY" | "SELL", price: number): number {
  const adjustment = (MARKET_SPREAD_BPS + MARKET_SLIPPAGE_BPS) / 20_000;
  return price * (side === "BUY" ? 1 + adjustment : 1 - adjustment);
}

function feeFor(symbol: string, qty: number, price: number, rate: number): number {
  return money(notional(symbol, qty, price) * rate);
}

function pnlOf(pos: Position, price: number): number {
  const contractSize = getDemoSymbol(pos.symbolName)?.contractSize ?? 1;
  const dir = pos.side === "LONG" ? 1 : -1;
  return (price - pos.entryPrice) * pos.quantity * contractSize * dir;
}

function recomputeEquity(): void {
  let unrealized = 0;
  let margin = 0;
  for (const p of positions) {
    const price = lastPrice.get(p.symbolName) ?? p.entryPrice;
    p.currentPrice = price;
    p.unrealizedPnl = pnlOf(p, price);
    unrealized += p.unrealizedPnl;
    margin += p.margin;
  }
  account.margin = money(margin);
  account.equity = money(account.balance + unrealized);
  account.freeMargin = money(account.equity - account.margin - pendingMargin());
  account.updatedAt = new Date().toISOString();
}

function emitEquity(): void {
  publish(DEMO_CHANNELS.account, {
    eventType: "EquityUpdated",
    accountId: account.id,
    equity: account.equity,
    balance: account.balance,
    freeMargin: account.freeMargin,
    marginUsed: account.margin,
  });
}

/** Recompute + broadcast once per batch of changes, never per position. */
function settle(): void {
  recomputeEquity();
  emitEquity();
}

// ── Positions ─────────────────────────────────────────────────────────────

function openPosition(
  symbol: string,
  side: "BUY" | "SELL",
  qty: number,
  price: number,
  tp?: number | null,
  sl?: number | null,
  entryCommission = 0,
): Position {
  const isLong = side === "BUY";
  const pos: Position = {
    id: uid(),
    accountId: account.id,
    symbolName: symbol,
    side: isLong ? "LONG" : "SHORT",
    quantity: qty,
    entryPrice: price,
    currentPrice: price,
    unrealizedPnl: 0,
    margin: money(marginFor(symbol, qty, price)),
    entryCommission,
    contractSize: getDemoSymbol(symbol)?.contractSize ?? 1,
    openedAt: new Date().toISOString(),
    takeProfit: tp ?? null,
    stopLoss: sl ?? null,
  };
  positions.push(pos);
  persistDemoState();
  publish(DEMO_CHANNELS.positions, {
    eventType: "PositionOpened",
    accountId: account.id,
    positionId: pos.id,
    _entity: { ...pos },
  });
  return pos;
}

function recordClose(
  pos: Position,
  qty: number,
  exitPrice: number,
  grossPnl: number,
  totalCommission: number,
  exitCommission: number,
): void {
  const now = new Date().toISOString();
  closed.unshift({
    id: uid(),
    accountId: account.id,
    symbolName: pos.symbolName,
    side: pos.side,
    quantity: qty,
    entryPrice: pos.entryPrice,
    exitPrice,
    realizedPnl: grossPnl,
    commission: totalCommission,
    swap: 0,
    openedAt: pos.openedAt,
    closedAt: now,
    isPartialClose: qty < pos.quantity,
  });
  fills.unshift({
    id: uid(),
    orderId: pos.id,
    accountId: account.id,
    symbolName: pos.symbolName,
    side: pos.side === "LONG" ? "SELL" : "BUY",
    quantity: qty,
    price: exitPrice,
    commission: exitCommission,
    realizedPnl: null,
    createdAt: now,
  });
}

/**
 * Close all or part of a position at `exitPrice`. Returns the realized P&L.
 * Does NOT settle — callers batch that so a burst of closes emits once.
 */
function closeAt(
  pos: Position,
  qty: number,
  exitPrice: number,
  exitFeeRate = TAKER_FEE_RATE,
): number {
  const idx = positions.indexOf(pos);
  const exitCommission = feeFor(pos.symbolName, qty, exitPrice, exitFeeRate);
  const entryCommission = money((pos.entryCommission ?? 0) * (qty / pos.quantity));
  const grossPnl = pnlOf({ ...pos, quantity: qty }, exitPrice);
  const realized = money(grossPnl - exitCommission - entryCommission);
  // Entry commission was already debited at fill time; only book the exit-side
  // cash movement here. The closed-trade row keeps gross P&L and both fees
  // separately so the history table can derive net P&L without double-counting.
  account.balance = money(account.balance + grossPnl - exitCommission);
  recordClose(pos, qty, exitPrice, grossPnl, money(exitCommission + entryCommission), exitCommission);

  if (qty >= pos.quantity) {
    if (idx >= 0) positions.splice(idx, 1);
    publish(DEMO_CHANNELS.positions, {
      eventType: "PositionClosed",
      accountId: account.id,
      positionId: pos.id,
    });
  } else {
    // Release margin proportionally to the closed size — otherwise a partial
    // close keeps reserving margin for units that are no longer held.
    const remaining = pos.quantity - qty;
    pos.margin = money(pos.margin * (remaining / pos.quantity));
    pos.entryCommission = money((pos.entryCommission ?? 0) - entryCommission);
    pos.quantity = remaining;
    publish(DEMO_CHANNELS.positions, {
      eventType: "PositionUpdated",
      accountId: account.id,
      positionId: pos.id,
      unrealizedPnl: pos.unrealizedPnl,
      quantity: pos.quantity,
      averagePrice: pos.entryPrice,
    });
  }
  persistDemoState();
  return realized;
}

export function closePosition(positionId: string, quantity?: number): { success: boolean } {
  const pos = positions.find((p) => p.id === positionId);
  if (!pos) throw new EngineError("POSITION_NOT_FOUND", "Position not found");

  let qty = pos.quantity;
  if (quantity != null) {
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new EngineError("INVALID_QUANTITY", "Close quantity must be a positive number");
    }
    qty = Math.min(quantity, pos.quantity);
  }

  const price = lastPrice.get(pos.symbolName) ?? pos.currentPrice ?? pos.entryPrice;
  closeAt(pos, qty, price);
  settle();
  return { success: true };
}

export function closeAllPositions(): { success: boolean } {
  if (positions.length === 0) return { success: true };
  for (const p of [...positions]) {
    const price = lastPrice.get(p.symbolName) ?? p.currentPrice ?? p.entryPrice;
    closeAt(p, p.quantity, price);
  }
  settle();
  return { success: true };
}

export function modifyPosition(
  positionId: string,
  mods: { takeProfit?: number | null; stopLoss?: number | null },
): Position {
  const pos = positions.find((p) => p.id === positionId);
  if (!pos) throw new EngineError("POSITION_NOT_FOUND", "Position not found");

  const reference = lastPrice.get(pos.symbolName) ?? pos.currentPrice ?? pos.entryPrice;
  validateProtection(
    pos.side === "LONG" ? "BUY" : "SELL",
    reference,
    mods.takeProfit,
    mods.stopLoss,
  );

  if (mods.takeProfit !== undefined) pos.takeProfit = mods.takeProfit;
  if (mods.stopLoss !== undefined) pos.stopLoss = mods.stopLoss;
  publish(DEMO_CHANNELS.positions, {
    eventType: "PositionUpdated",
    accountId: account.id,
    positionId,
    unrealizedPnl: pos.unrealizedPnl,
    quantity: pos.quantity,
    averagePrice: pos.entryPrice,
  });
  persistDemoState();
  return { ...pos };
}

// ── Orders ────────────────────────────────────────────────────────────────

export type PlaceOrderArgs = {
  accountId: string;
  symbol: string;
  side: string;
  type: string;
  quantity: number;
  price?: number;
  stopPrice?: number;
  takeProfit?: number;
  stopLoss?: number;
};

export type OrderModifications = {
  price?: number;
  stopPrice?: number;
  quantity?: number;
  takeProfit?: number | null;
  stopLoss?: number | null;
};

const ORDER_TYPES = new Set(["MARKET", "LIMIT", "STOP"]);

function publishOrder(eventType: string, order: Order): void {
  publish(DEMO_CHANNELS.orders, {
    eventType,
    accountId: account.id,
    orderId: order.id,
    _entity: { ...order },
  });
}

function newOrder(
  input: PlaceOrderArgs,
  side: "BUY" | "SELL",
  type: "MARKET" | "LIMIT" | "STOP",
  qty: number,
  limitPrice: number | null,
  stopPrice: number | null,
): Order {
  const now = new Date().toISOString();
  return {
    id: uid(),
    accountId: account.id,
    symbolName: input.symbol,
    side,
    type,
    quantity: qty,
    price: limitPrice,
    stopPrice,
    takeProfit: input.takeProfit ?? null,
    stopLoss: input.stopLoss ?? null,
    status: "PENDING",
    filledQuantity: 0,
    avgFillPrice: null,
    comment: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** Fill a resting or market order at `price`, opening the position. */
function fillOrder(order: Order, price: number, maker = false): void {
  const commission = feeFor(order.symbolName, order.quantity, price, maker ? MAKER_FEE_RATE : TAKER_FEE_RATE);
  account.balance = money(account.balance - commission);
  fills.unshift({
    id: uid(), orderId: order.id, accountId: account.id, symbolName: order.symbolName,
    side: order.side, quantity: order.quantity, price, commission, realizedPnl: null,
    createdAt: new Date().toISOString(),
  });
  order.status = "FILLED";
  order.filledQuantity = order.quantity;
  order.avgFillPrice = price;
  order.updatedAt = new Date().toISOString();
  publishOrder("OrderFilled", order);
  openPosition(order.symbolName, order.side, order.quantity, price, order.takeProfit, order.stopLoss, commission);
  persistDemoState();
}

/** Reject the order (and throw) when the account cannot carry it at `price`. */
function requireMargin(order: Order, price: number, maker = order.type === "LIMIT"): void {
  const feeRate = maker ? MAKER_FEE_RATE : TAKER_FEE_RATE;
  const required = marginFor(order.symbolName, order.quantity, price) +
    feeFor(order.symbolName, order.quantity, price, feeRate);
  if (required <= account.freeMargin) return;
  order.status = "REJECTED";
  order.updatedAt = new Date().toISOString();
  publishOrder("OrderRejected", order);
  throw new EngineError(
    "INSUFFICIENT_MARGIN",
    `Order needs ${required.toFixed(2)} margin, only ${account.freeMargin.toFixed(2)} free`,
  );
}

export function placeOrder(input: PlaceOrderArgs): Order {
  const symbol = requireSymbol(input.symbol);
  const qty = requireQuantity(input.quantity);

  const side: "BUY" | "SELL" = input.side === "SELL" ? "SELL" : "BUY";
  if (input.side !== "BUY" && input.side !== "SELL") {
    throw new EngineError("INVALID_SIDE", `Unknown order side: ${input.side}`);
  }

  const type = (input.type || "MARKET").toUpperCase();
  if (!ORDER_TYPES.has(type)) {
    throw new EngineError("INVALID_ORDER_TYPE", `Unsupported order type: ${input.type}`);
  }
  const orderType = type as "MARKET" | "LIMIT" | "STOP";

  const market = requireMarketPrice(symbol.name);

  let limitPrice: number | null = null;
  let stopPrice: number | null = null;
  let reference = market;

  if (orderType === "LIMIT") {
    limitPrice = toTick(requirePrice(input.price, "Limit price"), symbol.tickSize);
    reference = limitPrice;
  } else if (orderType === "STOP") {
    stopPrice = toTick(requirePrice(input.stopPrice, "Stop price"), symbol.tickSize);
    reference = stopPrice;
    // A buy stop sits above the market and a sell stop below it; the inverse
    // is a limit order and would trigger instantly.
    if (side === "BUY" ? stopPrice <= market : stopPrice >= market) {
      throw new EngineError(
        "INVALID_STOP_PRICE",
        `A ${side} stop must be ${side === "BUY" ? "above" : "below"} the market (${market})`,
      );
    }
  }

  validateProtection(side, reference, input.takeProfit, input.stopLoss);

  const order = newOrder(input, side, orderType, qty, limitPrice, stopPrice);
  orders.unshift(order);
  publishOrder("OrderPlaced", order);

  if (orderType === "MARKET") {
    const fillPrice = marketFillPrice(side, market);
    requireMargin(order, fillPrice);
    fillOrder(order, fillPrice);
    settle();
    return { ...order };
  }

  // A marketable limit takes liquidity immediately and pays taker fees.
  // Only genuinely resting orders reserve margin at their limit/stop reference.
  const limit = limitPrice;
  if (limit != null && (side === "BUY" ? market <= limit : market >= limit)) {
    const fillPrice = side === "BUY" ? Math.min(market, limit) : Math.max(market, limit);
    requireMargin(order, fillPrice, false);
    fillOrder(order, fillPrice);
    settle();
  } else {
    requireMargin(order, reference);
    settle();
    persistDemoState();
  }
  return { ...order };
}

export function modifyOrder(orderId: string, mods: OrderModifications): Order {
  const order = orders.find((o) => o.id === orderId);
  if (!order) throw new EngineError("ORDER_NOT_FOUND", "Order not found");
  if (order.status !== "PENDING") {
    throw new EngineError("ORDER_NOT_PENDING", `Cannot modify a ${order.status.toLowerCase()} order`);
  }

  const symbol = requireSymbol(order.symbolName);
  const market = lastPrice.get(order.symbolName) ?? order.price ?? order.stopPrice ?? 0;

  // Work out every new value and validate it before touching the order, so a
  // rejected modification leaves it exactly as it was.
  const quantity = mods.quantity !== undefined ? requireQuantity(mods.quantity) : order.quantity;
  const price =
    mods.price !== undefined && order.type === "LIMIT"
      ? toTick(requirePrice(mods.price, "Limit price"), symbol.tickSize)
      : order.price;
  let stopPrice = order.stopPrice;
  if (mods.stopPrice !== undefined && order.type === "STOP") {
    stopPrice = toTick(requirePrice(mods.stopPrice, "Stop price"), symbol.tickSize);
    if (order.side === "BUY" ? stopPrice <= market : stopPrice >= market) {
      throw new EngineError(
        "INVALID_STOP_PRICE",
        `A ${order.side} stop must be ${order.side === "BUY" ? "above" : "below"} the market (${market})`,
      );
    }
  }

  const reference = price ?? stopPrice ?? market;
  const takeProfit = mods.takeProfit !== undefined ? mods.takeProfit : order.takeProfit;
  const stopLoss = mods.stopLoss !== undefined ? mods.stopLoss : order.stopLoss;
  validateProtection(order.side, reference, takeProfit, stopLoss);
  const previous = {
    quantity: order.quantity, price: order.price, stopPrice: order.stopPrice,
    takeProfit: order.takeProfit, stopLoss: order.stopLoss,
  };
  const previousReservation = reservedMarginForOrder(order);
  Object.assign(order, { quantity, price, stopPrice, takeProfit, stopLoss });
  const feeRate = order.type === "LIMIT" ? MAKER_FEE_RATE : TAKER_FEE_RATE;
  const modifiedRequirement = marginFor(order.symbolName, quantity, reference) +
    feeFor(order.symbolName, quantity, reference, feeRate);
  if (modifiedRequirement > account.freeMargin + previousReservation) {
    Object.assign(order, previous);
    throw new EngineError("INSUFFICIENT_MARGIN", "Modified order exceeds available free margin");
  }

  order.updatedAt = new Date().toISOString();
  persistDemoState();
  settle();
  publishOrder("OrderModified", order);
  return { ...order };
}

export function cancelOrder(orderId: string): { success: boolean } {
  const order = orders.find((o) => o.id === orderId);
  if (!order) throw new EngineError("ORDER_NOT_FOUND", "Order not found");
  if (order.status !== "PENDING") {
    throw new EngineError(
      "ORDER_NOT_PENDING",
      `Cannot cancel a ${order.status.toLowerCase()} order`,
    );
  }
  order.status = "CANCELED";
  order.updatedAt = new Date().toISOString();
  persistDemoState();
  settle();
  publishOrder("OrderCanceled", order);
  return { success: true };
}

export function cancelAllOrders(): { success: boolean } {
  for (const order of orders) {
    if (order.status !== "PENDING") continue;
    order.status = "CANCELED";
    order.updatedAt = new Date().toISOString();
    publishOrder("OrderCanceled", order);
  }
  persistDemoState();
  settle();
  return { success: true };
}

/** Pending orders whose trigger price the current tick has reached. */
function triggeredOrders(symbolName: string, price: number): Order[] {
  return orders.filter((o) => {
    if (o.status !== "PENDING" || o.symbolName !== symbolName) return false;
    if (o.type === "LIMIT" && o.price != null) {
      return o.side === "BUY" ? price <= o.price : price >= o.price;
    }
    if (o.type === "STOP" && o.stopPrice != null) {
      return o.side === "BUY" ? price >= o.stopPrice : price <= o.stopPrice;
    }
    return false;
  });
}

function fillTriggered(symbolName: string, price: number): boolean {
  const triggered = triggeredOrders(symbolName, price);
  let filledAny = false;
  for (const order of triggered) {
    // A limit fills at its price or better; a stop becomes a market order and
    // fills at whatever the tick is, including simulated spread/slippage.
    const fillPrice =
      order.type === "LIMIT" && order.price != null
        ? order.side === "BUY"
          ? Math.min(price, order.price)
          : Math.max(price, order.price)
        : marketFillPrice(order.side, price);
    const maker = order.type === "LIMIT";
    const feeRate = maker ? MAKER_FEE_RATE : TAKER_FEE_RATE;
    const required = marginFor(symbolName, order.quantity, fillPrice) +
      feeFor(symbolName, order.quantity, fillPrice, feeRate);
    if (required > account.freeMargin + reservedMarginForOrder(order)) {
      // Not enough margin at trigger time — reject rather than fill into a
      // negative-equity position, matching broker behaviour.
      order.status = "REJECTED";
      order.updatedAt = new Date().toISOString();
      persistDemoState();
      publishOrder("OrderRejected", order);
      filledAny = true;
      continue;
    }
    fillOrder(order, fillPrice, maker);
    settle(); // so the next order in this tick sees the margin just used
    filledAny = true;
  }
  return filledAny;
}

/**
 * Exit price when SL/TP triggers. A take-profit is a resting limit, so it
 * fills at its own price even if the tick gapped past it; a stop-loss becomes
 * a market order and fills at the tick, which may be worse than the level.
 */
function stopExit(pos: Position, price: number): { price: number; feeRate: number } | null {
  const isLong = pos.side === "LONG";
  if (pos.takeProfit != null && (isLong ? price >= pos.takeProfit : price <= pos.takeProfit)) {
    // The take-profit is modeled as a resting limit order and therefore earns
    // maker fees. Stop-loss remains a market exit and pays taker fees.
    return { price: pos.takeProfit, feeRate: MAKER_FEE_RATE };
  }
  if (pos.stopLoss != null && (isLong ? price <= pos.stopLoss : price >= pos.stopLoss)) {
    return { price, feeRate: TAKER_FEE_RATE };
  }
  return null;
}

/** Called by the feed on every replayed tick: fills pending orders, marks positions, fires SL/TP. */
export function mark(symbol: string, price: number): void {
  if (!Number.isFinite(price) || price <= 0) return;
  lastPrice.set(symbol, price);

  let changed = fillTriggered(symbol, price);

  // Iterate a snapshot: closing a position mutates `positions` mid-loop.
  for (const pos of positions.filter((p) => p.symbolName === symbol)) {
    const exit = stopExit(pos, price);
    if (exit != null) {
      closeAt(pos, pos.quantity, exit.price, exit.feeRate);
      changed = true;
      continue;
    }
    pos.currentPrice = price;
    pos.unrealizedPnl = pnlOf(pos, price);
    changed = true;
    publish(DEMO_CHANNELS.positions, {
      eventType: "PositionUpdated",
      accountId: account.id,
      positionId: pos.id,
      unrealizedPnl: pos.unrealizedPnl,
      quantity: pos.quantity,
      averagePrice: pos.entryPrice,
    });
  }

  if (changed) {
    settle();
    const maintenance = positions.reduce(
      (total, p) => total + notional(p.symbolName, p.quantity, lastPrice.get(p.symbolName) ?? price) * MAINTENANCE_MARGIN_RATE,
      0,
    );
    if (positions.length > 0 && account.equity <= maintenance) {
      for (const p of [...positions]) {
        const liquidationPrice = marketFillPrice(p.side === "LONG" ? "SELL" : "BUY", lastPrice.get(p.symbolName) ?? price);
        closeAt(p, p.quantity, liquidationPrice);
        publish(DEMO_CHANNELS.positions, { eventType: "PositionLiquidated", accountId: account.id, positionId: p.id, reason: "MAINTENANCE_MARGIN" });
      }
      settle();
    }
  }
  if ((positions.length > 0 || orders.length > 0 || closed.length > 0 || fills.length > 0) &&
      Date.now() - lastPersistedAt >= 5_000) {
    persistDemoState();
  }
}

/** Test seam: reset every engine mutable so suites start from a clean account. */
export function __resetForTests(): void {
  positions.length = 0;
  orders.length = 0;
  closed.length = 0;
  fills.length = 0;
  lastPrice.clear();
  account.balance = STARTING_BALANCE;
  account.equity = STARTING_BALANCE;
  account.margin = 0;
  account.freeMargin = STARTING_BALANCE;
  lastPersistedAt = 0;
  if (typeof localStorage !== "undefined") localStorage.removeItem(DEMO_STORAGE_KEY);
}

restoreDemoState();
