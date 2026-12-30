/** Domain types of the crypto engine. Everything here is plain JSON. */

export type Side = "BUY" | "SELL";
export type MarginMode = "cross" | "isolated";
export type InstrumentKind = "perpetual" | "spot" | "inverse";
export type OrderType = "MARKET" | "LIMIT" | "STOP_MARKET" | "STOP_LIMIT" | "TAKE_PROFIT_MARKET";

export interface Instrument {
  /** Venue symbol, e.g. "BTCUSDT". */
  symbol: string;
  kind: InstrumentKind;
  base: string;
  quote: string;
  priceStep: number;
  qtyStep: number;
  minQty: number;
  /** Smallest order value in quote currency. */
  minNotional: number;
  maxLeverage: number;
  makerFee: number;
  takerFee: number;
}

export interface MarketPrices {
  bid: number;
  ask: number;
  last: number;
  mark: number;
}

export interface OrderRequest {
  symbol: string;
  side: Side;
  type: OrderType;
  quantity: number;
  price?: number;
  stopPrice?: number;
  reduceOnly?: boolean;
  /** Close whatever the position is when triggered (take-profit / stop-loss). */
  closePosition?: boolean;
  postOnly?: boolean;
  takeProfit?: number | null;
  stopLoss?: number | null;
}

export type OrderStatus = "OPEN" | "FILLED" | "CANCELED" | "REJECTED";

export interface EngineOrder extends OrderRequest {
  id: string;
  status: OrderStatus;
  createdAt: number;
  updatedAt: number;
  fillPrice?: number;
  reason?: string;
}

export interface EnginePosition {
  id: string;
  symbol: string;
  /** Signed: positive is long, negative is short. */
  quantity: number;
  entryPrice: number;
  leverage: number;
  marginMode: MarginMode;
  /** Collateral locked to this position when isolated, else 0. */
  isolatedMargin: number;
  openedAt: number;
  /** Entry fees not yet attributed to a closed part. */
  openFees: number;
  /** Funding not yet attributed to a closed part; negative was paid. */
  funding: number;
}

export interface Trade {
  id: string;
  symbol: string;
  side: "LONG" | "SHORT";
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  grossPnl: number;
  fees: number;
  funding: number;
  openedAt: number;
  closedAt: number;
  partial: boolean;
  liquidated: boolean;
}

export interface SymbolSettings {
  leverage: number;
  marginMode: MarginMode;
}

export interface EngineState {
  version: number;
  /** Cash including collateral locked in isolated positions. */
  wallet: number;
  positions: Record<string, EnginePosition>;
  /** Open orders only; finished ones move to `done`. */
  orders: EngineOrder[];
  done: EngineOrder[];
  trades: Trade[];
  settings: Record<string, SymbolSettings>;
  /** Last mark price per symbol, so equity is right before the feed connects. */
  marks: Record<string, number>;
  /** Time up to which prices were processed, per symbol. */
  seenAt: Record<string, number>;
  fundedAt: Record<string, number>;
  /** What this account was opened with; absent on accounts saved before there were several. */
  startingBalance?: number;
  /** Leverage and margin mode for symbols the trader has not set. */
  defaults?: SymbolSettings;
}

export interface AccountSnapshot {
  wallet: number;
  equity: number;
  unrealized: number;
  /** Position margin plus margin reserved by resting orders. */
  used: number;
  available: number;
}

export type EngineEvent =
  | { type: "order"; order: EngineOrder }
  | { type: "position"; change: "opened" | "updated" | "closed"; symbol: string; position: EnginePosition }
  | { type: "trade"; trade: Trade }
  | { type: "liquidation"; symbols: string[]; loss: number }
  | { type: "funding"; symbol: string; amount: number };

export class CryptoError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "CryptoError";
    this.code = code;
  }
}
