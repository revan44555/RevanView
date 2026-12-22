import type { Candle } from "../schemas.ts";
import { candleEngulfingStrategy } from "./strategies/candleEngulfing.ts";
import type { BacktestStrategy } from "./strategies/types.ts";

export type { BacktestStrategy } from "./strategies/types.ts";

export type BacktestConfig = {
  initialCapital: number;
  /** Fraction of current equity allocated to each entry, e.g. 0.1 = 10%. */
  positionSize: number;
  feeRate: number;
  slippageBps: number;
  stopLossPct?: number;
  takeProfitPct?: number;
  allowShort?: boolean;
};

export type BacktestTrade = {
  side: "LONG" | "SHORT";
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  returnPct: number;
  exitReason: "SIGNAL" | "STOP_LOSS" | "TAKE_PROFIT" | "END_OF_DATA";
};

export type BacktestResult = {
  config: BacktestConfig;
  trades: BacktestTrade[];
  equityCurve: { time: number; equity: number }[];
  initialCapital: number;
  finalEquity: number;
  netProfit: number;
  netProfitPct: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  profitFactor: number;
  maxDrawdown: number;
  strategy: { id: string; name: string };
};

type Position = {
  side: "LONG" | "SHORT";
  entryTime: number;
  entryPrice: number;
  quantity: number;
  entryFee: number;
};

/** Stable fingerprint of every candle field used by the simulation. */
export function fingerprintCandles(candles: Candle[]): string {
  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;
  const feed = (value: number) => {
    const text = Number.isFinite(value) ? value.toString() : "invalid";
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      hashA = Math.imul(hashA ^ code, 0x01000193);
      hashB = Math.imul(hashB ^ code, 0x85ebca6b);
    }
    hashA = Math.imul(hashA ^ 0xff, 0x01000193);
    hashB = Math.imul(hashB ^ 0xff, 0xc2b2ae35);
  };
  for (const candle of candles) {
    feed(candle.time);
    feed(candle.open);
    feed(candle.high);
    feed(candle.low);
    feed(candle.close);
    feed(candle.volume);
  }
  return `${candles.length}:${(hashA >>> 0).toString(16)}:${(hashB >>> 0).toString(16)}`;
}

function validate(candles: Candle[], config: BacktestConfig, strategy: BacktestStrategy): void {
  if (!strategy || typeof strategy.id !== "string" || !strategy.id.trim() ||
      typeof strategy.name !== "string" || !strategy.name.trim() ||
      !Number.isInteger(strategy.lookbackBars) || strategy.lookbackBars < 1 ||
      typeof strategy.getSignal !== "function") {
    throw new Error("A valid independent backtest strategy is required.");
  }
  if (candles.length <= strategy.lookbackBars) throw new Error("Not enough candles for the selected backtest strategy.");
  if (!Number.isFinite(config.initialCapital) || config.initialCapital <= 0) {
    throw new Error("Initial capital must be positive.");
  }
  if (!Number.isFinite(config.positionSize) || config.positionSize <= 0 || config.positionSize > 1) {
    throw new Error("positionSize must be between 0 and 1.");
  }
  if (!Number.isFinite(config.feeRate) || config.feeRate < 0 || config.feeRate >= 1) {
    throw new Error("feeRate must be between 0 and 1.");
  }
  if (!Number.isFinite(config.slippageBps) || config.slippageBps < 0 || config.slippageBps >= 10_000) {
    throw new Error("slippageBps must be between 0 and 10000 (exclusive).");
  }
  let previousTime = -Infinity;
  for (const candle of candles) {
    if (![candle.time, candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) ||
        candle.open <= 0 || candle.high <= 0 || candle.low <= 0 || candle.close <= 0 ||
        candle.high < Math.max(candle.open, candle.close) ||
        candle.low > Math.min(candle.open, candle.close) ||
        !Number.isFinite(candle.volume) || candle.volume < 0 || candle.time <= previousTime) {
      throw new Error("Candles must have valid OHLC prices and strictly increasing timestamps.");
    }
    previousTime = candle.time;
  }
  for (const [name, value] of [["stopLossPct", config.stopLossPct], ["takeProfitPct", config.takeProfitPct]] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value <= 0 || value >= 1)) {
      throw new Error(name + " must be a fraction between 0 and 1.");
    }
  }
}

function slipped(price: number, side: "BUY" | "SELL", bps: number): number {
  const rate = bps / 10_000;
  return price * (side === "BUY" ? 1 + rate : 1 - rate);
}

/**
 * Deterministic strategy-driven backtest with isolated signal evaluation.
 * Signals are calculated on candle close and orders fill at the NEXT candle open,
 * preventing look-ahead bias. Stops/targets use OHLC ranges and assume the
 * adverse stop executes first when both levels are touched in one candle.
 */
export function runBacktest(
  candles: Candle[],
  config: BacktestConfig,
  strategy: BacktestStrategy = candleEngulfingStrategy,
): BacktestResult {
  validate(candles, config, strategy);
  const firstExecutionIndex = strategy.lookbackBars;
  const trades: BacktestTrade[] = [];
  const equityCurve: BacktestResult["equityCurve"] = [];
  let equity = config.initialCapital;
  let position: Position | null = null;
  let peak = equity;
  let maxDrawdown = 0;

  const closePosition = (
    candle: Candle,
    rawPrice: number,
    reason: BacktestTrade["exitReason"],
  ) => {
    if (!position) return;
    const exitSide = position.side === "LONG" ? "SELL" : "BUY";
    const exitPrice = slipped(rawPrice, exitSide, config.slippageBps);
    const direction = position.side === "LONG" ? 1 : -1;
    const grossPnl = (exitPrice - position.entryPrice) * position.quantity * direction;
    const exitFee = exitPrice * position.quantity * config.feeRate;
    const fees = position.entryFee + exitFee;
    const netPnl = grossPnl - fees;
    equity += grossPnl - exitFee;
    trades.push({
      side: position.side,
      entryTime: position.entryTime,
      exitTime: candle.time,
      entryPrice: position.entryPrice,
      exitPrice,
      quantity: position.quantity,
      grossPnl,
      fees,
      netPnl,
      returnPct: position.entryPrice > 0 ? netPnl / (position.entryPrice * position.quantity) : 0,
      exitReason: reason,
    });
    position = null;
  };

  for (let i = firstExecutionIndex; i < candles.length; i += 1) {
    const candle = candles[i]!;
    // Use only completed bars through i - 1; execute the resulting signal
    // at this candle's open so no current-bar close leaks into the fill.
    // Give the strategy only its bounded, completed-candle window. Future bars
    // are not accessible to strategy code, preventing look-ahead by construction.
    const completedHistory = candles.slice(i - strategy.lookbackBars, i);
    const signal = strategy.getSignal(completedHistory);
    const longSignal = signal === "LONG";
    const shortSignal = signal === "SHORT";

    // A confirmed opposite strategy signal is known before this candle opens:
    // close at the open, then reverse immediately when shorting is enabled.
    const signalExit = position &&
      ((position.side === "LONG" && shortSignal) || (position.side === "SHORT" && longSignal));
    if (signalExit) closePosition(candle, candle.open, "SIGNAL");

    if (!position && (longSignal || (config.allowShort && shortSignal))) {
      const side = longSignal ? "LONG" : "SHORT";
      const entrySide = side === "LONG" ? "BUY" : "SELL";
      const entryPrice = slipped(candle.open, entrySide, config.slippageBps);
      const notional = equity * config.positionSize;
      const quantity = notional / entryPrice;
      const entryFee = entryPrice * quantity * config.feeRate;
      if (quantity > 0 && Number.isFinite(quantity) && entryFee < equity) {
        equity -= entryFee;
        position = { side, entryTime: candle.time, entryPrice, quantity, entryFee };
      }
    }

    // Stops/targets are intrabar OHLC checks after any open-price signal fill.
    if (position) {
      const isLong = position.side === "LONG";
      const stop = config.stopLossPct === undefined ? null :
        position.entryPrice * (isLong ? 1 - config.stopLossPct : 1 + config.stopLossPct);
      const target = config.takeProfitPct === undefined ? null :
        position.entryPrice * (isLong ? 1 + config.takeProfitPct : 1 - config.takeProfitPct);
      const stopHit = stop !== null && (isLong ? candle.low <= stop : candle.high >= stop);
      const targetHit = target !== null && (isLong ? candle.high >= target : candle.low <= target);
      // Stop-market orders gap at the open when price has already crossed the
      // stop. Profit-taking limits receive the open price when it is better.
      const stopFill = stop === null ? candle.open :
        (isLong ? Math.min(stop, candle.open) : Math.max(stop, candle.open));
      const targetFill = target === null ? candle.open :
        (isLong ? Math.max(target, candle.open) : Math.min(target, candle.open));
      if (stopHit) closePosition(candle, stopFill, "STOP_LOSS");
      else if (targetHit) closePosition(candle, targetFill, "TAKE_PROFIT");
    }

    const markAt = (rawPrice: number): number => {
      if (!position) return equity;
      const isLong = position.side === "LONG";
      const exitPrice = slipped(rawPrice, isLong ? "SELL" : "BUY", config.slippageBps);
      const unrealized = (exitPrice - position.entryPrice) * position.quantity * (isLong ? 1 : -1);
      const estimatedExitFee = exitPrice * position.quantity * config.feeRate;
      return equity + unrealized - estimatedExitFee;
    };

    const markedEquity = markAt(candle.close);
    if (position) {
      // OHLC does not reveal whether the high or low came first. Use the
      // favorable extreme to update the peak, then the adverse extreme to
      // measure a conservative worst-case intrabar drawdown.
      const isLong = position.side === "LONG";
      const favorableMark = markAt(isLong ? candle.high : candle.low);
      const adverseMark = markAt(isLong ? candle.low : candle.high);
      peak = Math.max(peak, favorableMark, markedEquity);
      if (peak > 0) maxDrawdown = Math.max(maxDrawdown, (peak - adverseMark) / peak);
    } else {
      peak = Math.max(peak, markedEquity);
    }
    if (peak > 0) maxDrawdown = Math.max(maxDrawdown, (peak - markedEquity) / peak);
    equityCurve.push({ time: candle.time, equity: markedEquity });
  }

  if (position) closePosition(candles[candles.length - 1]!, candles[candles.length - 1]!.close, "END_OF_DATA");
  peak = Math.max(peak, equity);
  if (peak > 0) maxDrawdown = Math.max(maxDrawdown, (peak - equity) / peak);
  if (equityCurve.length > 0) equityCurve[equityCurve.length - 1]!.equity = equity;
  const finalEquity = equity;
  const wins = trades.filter((trade) => trade.netPnl > 0);
  const losses = trades.filter((trade) => trade.netPnl < 0);
  const grossWins = wins.reduce((sum, trade) => sum + trade.netPnl, 0);
  const grossLosses = Math.abs(losses.reduce((sum, trade) => sum + trade.netPnl, 0));

  return {
    config: { ...config },
    strategy: { id: strategy.id, name: strategy.name },
    trades,
    equityCurve,
    initialCapital: config.initialCapital,
    finalEquity,
    netProfit: finalEquity - config.initialCapital,
    netProfitPct: (finalEquity - config.initialCapital) / config.initialCapital,
    totalTrades: trades.length,
    winningTrades: wins.length,
    losingTrades: losses.length,
    winRate: trades.length ? wins.length / trades.length : 0,
    profitFactor: grossLosses > 0 ? grossWins / grossLosses : grossWins > 0 ? Infinity : 0,
    maxDrawdown,
  };
}

