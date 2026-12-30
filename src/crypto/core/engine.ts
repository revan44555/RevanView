/**
 * One-way (net) derivatives account: matching, margin, funding, liquidation.
 *
 * Pure with respect to the outside world: prices are fed in, the clock and ids
 * are injected, state is plain JSON and every change is reported as an event.
 */
import { money, roundToStep } from "./math.ts";
import { ORDER_BEHAVIOURS, type Execution } from "./orders.ts";
import { defaultTiers, liquidationPrice, maintenanceMargin, tierFor, type TiersFor } from "./risk.ts";
import {
  CryptoError,
  type AccountSnapshot,
  type EngineEvent,
  type EngineOrder,
  type EnginePosition,
  type EngineState,
  type Instrument,
  type MarketPrices,
  type OrderRequest,
  type Side,
  type SymbolSettings,
} from "./types.ts";

export const STATE_VERSION = 1;
export const STARTING_BALANCE = 100_000;
const DEFAULT_SETTINGS: SymbolSettings = { leverage: 10, marginMode: "cross" };
const KEEP_DONE = 200;
const KEEP_TRADES = 1000;

export const emptyState = (wallet = STARTING_BALANCE): EngineState => ({
  version: STATE_VERSION, wallet, positions: {}, orders: [], done: [], trades: [],
  settings: {}, marks: {}, seenAt: {}, fundedAt: {},
});

export interface EngineOptions {
  instrument: (symbol: string) => Instrument | undefined;
  tiersFor?: TiersFor;
  now?: () => number;
  newId?: () => string;
  /** Adjust taker fills, e.g. for depth-based slippage. */
  fillPrice?: (symbol: string, side: Side, quantity: number, price: number) => number;
}

/** One historical bar, used to replay time the app was closed. */
export interface PriceBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

const signed = (side: Side, quantity: number) => (side === "BUY" ? quantity : -quantity);

export class Engine {
  state: EngineState;
  private readonly market = new Map<string, MarketPrices>();
  private readonly listeners = new Set<(event: EngineEvent) => void>();
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly tiers: TiersFor;
  private counter = 0;
  /** Time stamped on changes while history is being replayed. */
  private replayTime: number | null = null;
  /** A passive engine tracks prices but never acts on them (a second tab). */
  passive = false;

  constructor(private readonly options: EngineOptions, state: EngineState = emptyState()) {
    this.state = state;
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => `${this.now().toString(36)}-${(++this.counter).toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
    this.tiers = options.tiersFor ?? defaultTiers;
  }

  subscribe(listener: (event: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: EngineEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  private time(): number {
    return this.replayTime ?? this.now();
  }

  // ── Reads ───────────────────────────────────────────────

  prices(symbol: string): MarketPrices | undefined {
    return this.market.get(symbol);
  }

  markOf(symbol: string): number | undefined {
    return this.market.get(symbol)?.mark ?? this.state.marks[symbol];
  }

  settingsFor(symbol: string): SymbolSettings {
    // Spot is paid for in full: the coins bought are the position.
    if (this.options.instrument(symbol)?.kind === "spot") return { leverage: 1, marginMode: "isolated" };
    const own = this.state.settings[symbol];
    if (own) return own;
    const defaults = this.state.defaults ?? DEFAULT_SETTINGS;
    // An account opened at 100x must still trade a market that stops at 20x.
    const max = this.options.instrument(symbol)?.maxLeverage ?? defaults.leverage;
    return { leverage: Math.min(defaults.leverage, max), marginMode: defaults.marginMode };
  }

  unrealized(position: EnginePosition): number {
    const mark = this.markOf(position.symbol) ?? position.entryPrice;
    return money((mark - position.entryPrice) * position.quantity);
  }

  positionMargin(position: EnginePosition): number {
    if (position.marginMode === "isolated") return position.isolatedMargin;
    const mark = this.markOf(position.symbol) ?? position.entryPrice;
    return money((Math.abs(position.quantity) * mark) / position.leverage);
  }

  /** Margin and fee a resting order holds back. Reducing orders hold nothing. */
  private reservedBy(order: EngineOrder): number {
    if (order.reduceOnly || order.closePosition) return 0;
    const price = order.price ?? order.stopPrice ?? this.markOf(order.symbol) ?? 0;
    const opening = this.openingQuantity(order.symbol, order.side, order.quantity);
    const fee = this.options.instrument(order.symbol)?.takerFee ?? 0;
    return money(opening * price * (1 / this.settingsFor(order.symbol).leverage + fee));
  }

  /** The part of a trade that adds exposure rather than closing it. */
  private openingQuantity(symbol: string, side: Side, quantity: number): number {
    const held = this.state.positions[symbol]?.quantity ?? 0;
    if (held === 0 || Math.sign(held) === Math.sign(signed(side, 1))) return quantity;
    return Math.max(0, quantity - Math.abs(held));
  }

  account(): AccountSnapshot {
    let unrealized = 0;
    let used = 0;
    let crossUnrealized = 0;
    let isolatedLocked = 0;
    for (const p of Object.values(this.state.positions)) {
      const pnl = this.unrealized(p);
      unrealized += pnl;
      used += this.positionMargin(p);
      if (p.marginMode === "isolated") isolatedLocked += p.isolatedMargin;
      else crossUnrealized += pnl - this.positionMargin(p);
    }
    const reserved = this.state.orders.reduce((sum, o) => sum + this.reservedBy(o), 0);
    return {
      wallet: money(this.state.wallet),
      equity: money(this.state.wallet + unrealized),
      unrealized: money(unrealized),
      used: money(used + reserved),
      available: money(this.state.wallet - isolatedLocked + crossUnrealized - reserved),
    };
  }

  liquidationPriceOf(symbol: string): number | null {
    const position = this.state.positions[symbol];
    // Coins paid for in full cannot be liquidated.
    if (!position || this.options.instrument(symbol)?.kind === "spot") return null;
    let collateral = position.isolatedMargin;
    if (position.marginMode === "cross") {
      collateral = this.state.wallet;
      for (const p of Object.values(this.state.positions)) {
        if (p.marginMode === "isolated") collateral -= p.isolatedMargin;
        else if (p.symbol !== symbol) {
          collateral += this.unrealized(p) - maintenanceMargin(this.tiers(p.symbol), Math.abs(p.quantity) * (this.markOf(p.symbol) ?? p.entryPrice));
        }
      }
    }
    return liquidationPrice(this.tiers(symbol), position.quantity, position.entryPrice, collateral);
  }

  /** What an order would cost, without placing it. */
  preview(request: OrderRequest): { price: number; notional: number; margin: number; fee: number; liquidation: number | null } {
    const instrument = this.requireInstrument(request.symbol);
    const market = this.requireMarket(request.symbol);
    const price = request.price ?? request.stopPrice ?? (request.side === "BUY" ? market.ask : market.bid);
    const { leverage, marginMode } = this.settingsFor(request.symbol);
    const notional = money(request.quantity * price);
    const margin = money((this.openingQuantity(request.symbol, request.side, request.quantity) * price) / leverage);
    const net = (this.state.positions[request.symbol]?.quantity ?? 0) + signed(request.side, request.quantity);
    const collateral = marginMode === "isolated" ? (Math.abs(net) * price) / leverage : this.account().available + (Math.abs(net) * price) / leverage;
    return {
      price,
      notional,
      margin,
      fee: money(notional * instrument.takerFee),
      liquidation: liquidationPrice(this.tiers(request.symbol), net, price, collateral),
    };
  }

  // ── Commands ────────────────────────────────────────────

  configure(symbol: string, settings: SymbolSettings): void {
    const instrument = this.requireInstrument(symbol);
    const leverage = Math.round(settings.leverage);
    if (!(leverage >= 1 && leverage <= instrument.maxLeverage)) {
      throw new CryptoError("BAD_LEVERAGE", `Leverage must be between 1x and ${instrument.maxLeverage}x`);
    }
    const position = this.state.positions[symbol];
    if (position) {
      if (position.marginMode !== settings.marginMode) throw new CryptoError("POSITION_OPEN", "Close the position before changing margin mode");
      const notional = Math.abs(position.quantity) * (this.markOf(symbol) ?? position.entryPrice);
      if (leverage > tierFor(this.tiers(symbol), notional).maxLeverage) throw new CryptoError("BAD_LEVERAGE", "The position is too large for that leverage");
      if (position.marginMode === "isolated") {
        const target = money((Math.abs(position.quantity) * position.entryPrice) / leverage);
        const extra = target - position.isolatedMargin;
        if (extra > this.account().available) throw new CryptoError("INSUFFICIENT_MARGIN", "Not enough free balance for that leverage");
        position.isolatedMargin = target;
      } else if (leverage < position.leverage) {
        const extra = notional / leverage - notional / position.leverage;
        if (extra > this.account().available) throw new CryptoError("INSUFFICIENT_MARGIN", "Not enough free balance for that leverage");
      }
      position.leverage = leverage;
      this.emit({ type: "position", change: "updated", symbol, position: { ...position } });
    }
    this.state.settings[symbol] = { leverage, marginMode: settings.marginMode };
  }

  place(request: OrderRequest): EngineOrder {
    const order = this.validate(request);
    const behaviour = ORDER_BEHAVIOURS[order.type];
    const market = this.requireMarket(order.symbol);
    const execution = behaviour.onSubmit(order, market);
    if (execution.kind === "fill") {
      this.assertAffordable(order, execution.price);
      this.fill(order, execution);
    } else {
      this.assertAffordable(order, order.price ?? order.stopPrice ?? market.mark);
      this.state.orders.push(order);
      this.emit({ type: "order", order: { ...order } });
    }
    return { ...order };
  }

  modifyOrder(id: string, changes: Partial<Pick<OrderRequest, "price" | "stopPrice" | "quantity" | "takeProfit" | "stopLoss">>): EngineOrder {
    const index = this.state.orders.findIndex((o) => o.id === id);
    const current = this.state.orders[index];
    if (!current) throw new CryptoError("ORDER_NOT_FOUND", "Order not found");
    this.state.orders.splice(index, 1);
    try {
      const next = { ...this.validate({ ...current, ...changes }), id, createdAt: current.createdAt };
      const market = this.requireMarket(next.symbol);
      const execution = ORDER_BEHAVIOURS[next.type].onSubmit(next, market);
      this.assertAffordable(next, execution.kind === "fill" ? execution.price : (next.price ?? next.stopPrice ?? market.mark));
      if (execution.kind === "fill") this.fill(next, execution);
      else {
        this.state.orders.splice(index, 0, next);
        this.emit({ type: "order", order: { ...next } });
      }
      return { ...next };
    } catch (error) {
      this.state.orders.splice(index, 0, current);
      throw error;
    }
  }

  cancel(id: string, reason = "user"): void {
    const order = this.state.orders.find((o) => o.id === id);
    if (!order) throw new CryptoError("ORDER_NOT_FOUND", "Order not found");
    this.finish(order, "CANCELED", reason);
  }

  cancelAll(symbol?: string): void {
    for (const order of [...this.state.orders]) {
      if (!symbol || order.symbol === symbol) this.finish(order, "CANCELED", "user");
    }
  }

  close(symbol: string, quantity?: number): void {
    const position = this.state.positions[symbol];
    if (!position) throw new CryptoError("POSITION_NOT_FOUND", "Position not found");
    const size = Math.abs(position.quantity);
    this.place({
      symbol,
      side: position.quantity > 0 ? "SELL" : "BUY",
      type: "MARKET",
      quantity: quantity == null ? size : Math.min(quantity, size),
      reduceOnly: true,
    });
  }

  /** Set (number), remove (null) or keep (undefined) the take-profit and stop-loss. */
  protect(symbol: string, levels: { takeProfit?: number | null; stopLoss?: number | null }): void {
    const position = this.state.positions[symbol];
    if (!position) throw new CryptoError("POSITION_NOT_FOUND", "Position not found");
    const market = this.requireMarket(symbol);
    const long = position.quantity > 0;
    this.assertProtection(long, market.last, levels.takeProfit, levels.stopLoss);
    const set = (type: "TAKE_PROFIT_MARKET" | "STOP_MARKET", level: number | null | undefined) => {
      if (level === undefined) return;
      const existing = this.state.orders.find((o) => o.symbol === symbol && o.closePosition && o.type === type);
      if (existing) this.finish(existing, "CANCELED", "replaced");
      if (level === null) return;
      this.place({ symbol, side: long ? "SELL" : "BUY", type, quantity: Math.abs(position.quantity), stopPrice: level, closePosition: true, reduceOnly: true });
    };
    set("TAKE_PROFIT_MARKET", levels.takeProfit);
    set("STOP_MARKET", levels.stopLoss);
    this.emit({ type: "position", change: "updated", symbol, position: { ...position } });
  }

  protectionOf(symbol: string): { takeProfit: number | null; stopLoss: number | null } {
    const find = (type: string) => this.state.orders.find((o) => o.symbol === symbol && o.closePosition && o.type === type)?.stopPrice ?? null;
    return { takeProfit: find("TAKE_PROFIT_MARKET"), stopLoss: find("STOP_MARKET") };
  }

  // ── Market input ────────────────────────────────────────

  /** Feed any subset of the prices. Triggers and liquidation run once all are known. */
  update(symbol: string, prices: Partial<MarketPrices>): void {
    const previous = this.market.get(symbol) ?? { bid: 0, ask: 0, last: 0, mark: this.state.marks[symbol] ?? 0 };
    const next = { ...previous };
    for (const key of ["bid", "ask", "last", "mark"] as const) {
      const value = prices[key];
      if (value != null && Number.isFinite(value) && value > 0) next[key] = value;
    }
    // Spot has no mark price: it is worth what it last traded at.
    const spot = this.options.instrument(symbol)?.kind === "spot";
    if (spot && next.last) next.mark = next.last;
    // Until a trade or mark arrives, the middle of the book stands in.
    if (next.bid && next.ask) {
      next.last ||= (next.bid + next.ask) / 2;
      next.mark ||= next.last;
    }
    if (!next.bid || !next.ask) {
      this.market.set(symbol, next);
      return;
    }
    this.market.set(symbol, next);
    this.state.marks[symbol] = next.mark;
    if (!this.passive) this.evaluate(symbol, next);
  }

  /**
   * Replay a bar. Price moves continuously between its four points, so a level
   * crossed inside a segment trades at that level; a gap at the open trades at
   * the open. The extreme that hurts the position is visited first.
   */
  bar(symbol: string, bar: PriceBar): void {
    const long = (this.state.positions[symbol]?.quantity ?? 0) >= 0;
    const path = long ? [bar.open, bar.low, bar.high, bar.close] : [bar.open, bar.high, bar.low, bar.close];
    const at = (price: number) => this.update(symbol, { bid: price, ask: price, last: price, mark: price });
    this.replayTime = bar.time;
    try {
      at(path[0]!);
      for (let i = 1; i < path.length; i += 1) {
        const from = path[i - 1]!;
        const to = path[i]!;
        const levels = this.state.orders
          .filter((o) => o.symbol === symbol)
          .map((o) => ORDER_BEHAVIOURS[o.type].level(o))
          .concat(this.liquidationPriceOf(symbol) ?? undefined)
          .filter((l): l is number => l != null && l >= Math.min(from, to) && l <= Math.max(from, to))
          .sort((a, b) => Math.abs(a - from) - Math.abs(b - from));
        // Nudge past the liquidation level so rounding cannot leave it untouched.
        for (const level of levels) at(level);
        at(to);
      }
      this.state.seenAt[symbol] = bar.time;
    } finally {
      this.replayTime = null;
    }
  }

  applyFunding(symbol: string, rate: number, time: number, markPrice?: number): void {
    if (time <= (this.state.fundedAt[symbol] ?? 0) || !Number.isFinite(rate)) return;
    this.state.fundedAt[symbol] = time;
    const position = this.state.positions[symbol];
    const mark = markPrice ?? this.markOf(symbol);
    if (!position || !mark || position.openedAt >= time) return;
    const amount = money(-position.quantity * mark * rate);
    this.state.wallet = money(this.state.wallet + amount);
    position.funding = money(position.funding + amount);
    if (position.marginMode === "isolated") position.isolatedMargin = money(position.isolatedMargin + amount);
    this.emit({ type: "funding", symbol, amount });
    this.emit({ type: "position", change: "updated", symbol, position: { ...position } });
    this.liquidate(symbol);
  }

  // ── Internals ───────────────────────────────────────────

  private requireInstrument(symbol: string): Instrument {
    const instrument = this.options.instrument(symbol);
    if (!instrument) throw new CryptoError("UNKNOWN_SYMBOL", `Unknown symbol: ${symbol}`);
    return instrument;
  }

  private requireMarket(symbol: string): MarketPrices {
    const market = this.market.get(symbol);
    if (!market?.bid || !market.ask) throw new CryptoError("NO_MARKET_PRICE", `No price for ${symbol} yet`);
    return market;
  }

  private validate(request: OrderRequest): EngineOrder {
    const instrument = this.requireInstrument(request.symbol);
    const behaviour = ORDER_BEHAVIOURS[request.type];
    if (!behaviour) throw new CryptoError("BAD_ORDER_TYPE", `Unsupported order type: ${request.type}`);
    if (instrument.kind === "inverse") throw new CryptoError("VIEW_ONLY", "COIN-M sözleşmelerinde demo işlem yok; yalnızca grafik ve fiyat");
    const position = this.state.positions[request.symbol];
    // Spot cannot be sold short: a sale only reduces what is held.
    if (instrument.kind === "spot" && request.side === "SELL") {
      const held = position?.quantity ?? 0;
      if (request.quantity > held + instrument.qtyStep / 2) {
        throw new CryptoError("SPOT_NO_SHORT", held > 0 ? `En fazla ${held} ${instrument.base} satabilirsiniz` : `Satılacak ${instrument.base} yok (spotta açığa satış olmaz)`);
      }
      request = { ...request, reduceOnly: true };
    }
    const reducing = Boolean(request.reduceOnly || request.closePosition);
    if (reducing && (!position || Math.sign(position.quantity) === Math.sign(signed(request.side, 1)))) {
      throw new CryptoError("REDUCE_ONLY", "A reduce-only order needs an opposite position");
    }
    let quantity = roundToStep(request.quantity, instrument.qtyStep, "down");
    // Closing the whole position must not leave dust behind.
    if (reducing && Math.abs(request.quantity - Math.abs(position!.quantity)) < instrument.qtyStep / 2) quantity = Math.abs(position!.quantity);
    if (!(quantity > 0) || (!reducing && quantity < instrument.minQty)) {
      throw new CryptoError("BAD_QUANTITY", `Minimum quantity is ${instrument.minQty} ${instrument.base}`);
    }
    const order: EngineOrder = { ...request, quantity, id: this.newId(), status: "OPEN", createdAt: this.time(), updatedAt: this.time() };
    for (const field of behaviour.needs) {
      const value = request[field];
      if (value == null || !(value > 0) || !Number.isFinite(value)) throw new CryptoError("BAD_PRICE", "A positive price is required");
      order[field] = roundToStep(value, instrument.priceStep);
    }
    const reference = order.price ?? order.stopPrice ?? this.requireMarket(order.symbol).last;
    if (!reducing) {
      if (quantity * reference < instrument.minNotional - 1e-9) throw new CryptoError("MIN_NOTIONAL", `Minimum order value is ${instrument.minNotional} ${instrument.quote}`);
      this.assertProtection(order.side === "BUY", reference, order.takeProfit, order.stopLoss);
    }
    return order;
  }

  private assertProtection(long: boolean, reference: number, takeProfit?: number | null, stopLoss?: number | null): void {
    if (takeProfit != null && !(takeProfit > 0 && (long ? takeProfit > reference : takeProfit < reference))) {
      throw new CryptoError("BAD_TAKE_PROFIT", `Take-profit must be ${long ? "above" : "below"} ${reference}`);
    }
    if (stopLoss != null && !(stopLoss > 0 && (long ? stopLoss < reference : stopLoss > reference))) {
      throw new CryptoError("BAD_STOP_LOSS", `Stop-loss must be ${long ? "below" : "above"} ${reference}`);
    }
  }

  private assertAffordable(order: EngineOrder, price: number): void {
    const opening = order.reduceOnly || order.closePosition ? 0 : this.openingQuantity(order.symbol, order.side, order.quantity);
    if (!opening) return;
    const instrument = this.requireInstrument(order.symbol);
    const { leverage } = this.settingsFor(order.symbol);
    const exposure = opening + (Math.abs(this.state.positions[order.symbol]?.quantity ?? 0));
    const maxLeverage = Math.min(instrument.maxLeverage, tierFor(this.tiers(order.symbol), exposure * price).maxLeverage);
    if (leverage > maxLeverage) throw new CryptoError("BAD_LEVERAGE", `At this size the highest leverage is ${maxLeverage}x`);
    const required = opening * price * (1 / leverage + instrument.takerFee);
    const available = this.account().available;
    if (required > available + 1e-8) {
      throw new CryptoError("INSUFFICIENT_MARGIN", `Needs ${required.toFixed(2)} ${instrument.quote}, ${Math.max(0, available).toFixed(2)} available`);
    }
  }

  private finish(order: EngineOrder, status: "FILLED" | "CANCELED" | "REJECTED", reason?: string): void {
    const index = this.state.orders.indexOf(order);
    if (index >= 0) this.state.orders.splice(index, 1);
    Object.assign(order, { status, reason, updatedAt: this.time() });
    this.state.done.unshift(order);
    this.state.done.length = Math.min(this.state.done.length, KEEP_DONE);
    this.emit({ type: "order", order: { ...order } });
  }

  private evaluate(symbol: string, market: MarketPrices): void {
    for (const order of this.state.orders.filter((o) => o.symbol === symbol)) {
      // An earlier fill in this pass may have cancelled it.
      if (!this.state.orders.includes(order)) continue;
      let execution = ORDER_BEHAVIOURS[order.type].onPrice(order, market);
      if (execution.kind === "become") {
        order.type = execution.type;
        try {
          execution = ORDER_BEHAVIOURS[order.type].onSubmit(order, market);
        } catch (error) {
          this.finish(order, "REJECTED", (error as Error).message);
          continue;
        }
        this.emit({ type: "order", order: { ...order } });
      }
      if (execution.kind !== "fill") continue;
      // Its own reservation must not count against it.
      this.state.orders.splice(this.state.orders.indexOf(order), 1);
      try {
        this.assertAffordable(order, execution.price);
      } catch (error) {
        this.finish(order, "REJECTED", (error as Error).message);
        continue;
      }
      this.fill(order, execution);
    }
    this.liquidate(symbol);
  }

  private fill(order: EngineOrder, execution: Extract<Execution, { kind: "fill" }>): void {
    const instrument = this.requireInstrument(order.symbol);
    const { symbol, side } = order;
    let position = this.state.positions[symbol];
    let quantity = order.quantity;
    if (order.closePosition || order.reduceOnly) {
      if (!position || Math.sign(position.quantity) === Math.sign(signed(side, 1))) {
        this.finish(order, "CANCELED", "nothing to reduce");
        return;
      }
      quantity = order.closePosition ? Math.abs(position.quantity) : Math.min(quantity, Math.abs(position.quantity));
    }
    const raw = execution.price;
    const price = execution.maker || !this.options.fillPrice ? raw : this.options.fillPrice(symbol, side, quantity, raw);
    const feeRate = execution.maker ? instrument.makerFee : instrument.takerFee;
    Object.assign(order, { quantity, fillPrice: price });
    this.finish(order, "FILLED");

    let remaining = quantity;
    if (position && Math.sign(position.quantity) !== Math.sign(signed(side, 1))) {
      const closing = Math.min(remaining, Math.abs(position.quantity));
      this.reduce(position, closing, price, money(closing * price * feeRate));
      remaining = roundToStep(remaining - closing, instrument.qtyStep);
      position = this.state.positions[symbol];
    }
    if (remaining <= 0 || order.reduceOnly) return;

    const fee = money(remaining * price * feeRate);
    this.state.wallet = money(this.state.wallet - fee);
    const settings = this.settingsFor(symbol);
    const locked = settings.marginMode === "isolated" ? money((remaining * price) / settings.leverage) : 0;
    if (position) {
      const size = Math.abs(position.quantity);
      position.entryPrice = money((position.entryPrice * size + price * remaining) / (size + remaining));
      position.quantity = roundToStep(position.quantity + signed(side, remaining), instrument.qtyStep);
      position.isolatedMargin = money(position.isolatedMargin + locked);
      position.openFees = money(position.openFees + fee);
      this.emit({ type: "position", change: "updated", symbol, position: { ...position } });
    } else {
      position = {
        id: this.newId(), symbol, quantity: signed(side, remaining), entryPrice: price,
        leverage: settings.leverage, marginMode: settings.marginMode, isolatedMargin: locked,
        openedAt: this.time(), openFees: fee, funding: 0,
      };
      this.state.positions[symbol] = position;
      this.emit({ type: "position", change: "opened", symbol, position: { ...position } });
    }
    this.attachProtection(symbol, order);
  }

  private attachProtection(symbol: string, entry: EngineOrder): void {
    const market = this.market.get(symbol);
    if (!market || (entry.takeProfit == null && entry.stopLoss == null)) return;
    for (const levels of [{ takeProfit: entry.takeProfit ?? undefined }, { stopLoss: entry.stopLoss ?? undefined }]) {
      try {
        this.protect(symbol, levels);
      } catch {
        // The market already passed this level; the fill itself stands.
      }
    }
  }

  private reduce(position: EnginePosition, quantity: number, price: number, exitFee: number, liquidated = false, pnlOverride?: number): void {
    const size = Math.abs(position.quantity);
    const share = quantity / size;
    const direction = Math.sign(position.quantity);
    const grossPnl = pnlOverride ?? money((price - position.entryPrice) * quantity * direction);
    const openFees = money(position.openFees * share);
    const funding = money(position.funding * share);
    this.state.wallet = money(this.state.wallet + grossPnl - exitFee);
    const partial = quantity < size - 1e-12;
    const trade = {
      id: this.newId(), symbol: position.symbol, side: direction > 0 ? ("LONG" as const) : ("SHORT" as const),
      quantity, entryPrice: position.entryPrice, exitPrice: price, grossPnl, fees: money(openFees + exitFee), funding,
      openedAt: position.openedAt, closedAt: this.time(), partial, liquidated,
    };
    this.state.trades.unshift(trade);
    this.state.trades.length = Math.min(this.state.trades.length, KEEP_TRADES);
    this.emit({ type: "trade", trade });
    if (partial) {
      position.quantity = Number((position.quantity - direction * quantity).toFixed(12));
      position.isolatedMargin = money(position.isolatedMargin * (1 - share));
      position.openFees = money(position.openFees - openFees);
      position.funding = money(position.funding - funding);
      this.emit({ type: "position", change: "updated", symbol: position.symbol, position: { ...position } });
      return;
    }
    delete this.state.positions[position.symbol];
    this.emit({ type: "position", change: "closed", symbol: position.symbol, position: { ...position, quantity: 0 } });
    for (const order of this.state.orders.filter((o) => o.symbol === position.symbol && (o.reduceOnly || o.closePosition))) {
      this.finish(order, "CANCELED", "position closed");
    }
  }

  private liquidate(symbol: string): void {
    const position = this.state.positions[symbol];
    if (!position) return;
    const maintenance = (p: EnginePosition) => maintenanceMargin(this.tiers(p.symbol), Math.abs(p.quantity) * (this.markOf(p.symbol) ?? p.entryPrice));

    if (position.marginMode === "isolated") {
      if (position.isolatedMargin + this.unrealized(position) > maintenance(position) + 1e-7) return;
      // The exchange keeps what is left: the whole isolated collateral is lost.
      const loss = position.isolatedMargin;
      this.reduce(position, Math.abs(position.quantity), this.markOf(symbol)!, 0, true, -loss);
      this.emit({ type: "liquidation", symbols: [symbol], loss });
      return;
    }

    const cross = Object.values(this.state.positions).filter((p) => p.marginMode === "cross");
    const locked = Object.values(this.state.positions).reduce((s, p) => s + p.isolatedMargin, 0);
    const equity = this.state.wallet - locked + cross.reduce((s, p) => s + this.unrealized(p), 0);
    if (equity > cross.reduce((s, p) => s + maintenance(p), 0) + 1e-7) return;
    const before = this.state.wallet;
    for (const p of cross) {
      const mark = this.markOf(p.symbol) ?? p.entryPrice;
      this.reduce(p, Math.abs(p.quantity), mark, money(Math.abs(p.quantity) * mark * (this.options.instrument(p.symbol)?.takerFee ?? 0)), true);
    }
    // A gap cannot take more than the cross collateral.
    this.state.wallet = money(Math.max(this.state.wallet, locked));
    this.emit({ type: "liquidation", symbols: cross.map((p) => p.symbol), loss: money(before - this.state.wallet) });
  }
}
