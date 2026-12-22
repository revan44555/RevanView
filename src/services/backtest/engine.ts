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
  /** Entry order type. LIMIT orders are one-bar IOC orders based on the signal bar close. */
  entryOrderType?: "MARKET" | "LIMIT";
  /** Limit price offset from signal-bar close in basis points; positive buys higher / sells lower. */
  limitOffsetBps?: number;
  /** Maximum fraction of the execution candle's reported volume available to this simulated order. */
  maxVolumeParticipationPct?: number;
  stopLossPct?: number;
  takeProfitPct?: number;
  allowShort?: boolean;
  /** First candle index eligible for execution; earlier candles are warm-up only. */
  startIndex?: number;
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
  entryOrderType: "MARKET" | "LIMIT";
  requestedQuantity: number;
  filledPct: number;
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
  /** Net profit factor, after entry and exit fees. */
  profitFactor: number;
  grossProfitFactor: number;
  netProfitFactor: number;
  grossProfit: number;
  grossLoss: number;
  totalFees: number;
  averageWin: number;
  averageLoss: number;
  expectancy: number;
  averageTradeDuration: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  longTrades: number;
  shortTrades: number;
  exposurePct: number;
  maxDrawdown: number;
  strategy: { id: string; name: string };
};

type Position = {
  side: "LONG" | "SHORT";
  entryTime: number;
  entryPrice: number;
  quantity: number;
  entryFee: number;
  requestedQuantity: number;
  entryOrderType: "MARKET" | "LIMIT";
  filledPct: number;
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
  if (config.entryOrderType !== undefined && config.entryOrderType !== "MARKET" && config.entryOrderType !== "LIMIT") {
    throw new Error("entryOrderType must be MARKET or LIMIT.");
  }
  if (config.limitOffsetBps !== undefined &&
      (!Number.isFinite(config.limitOffsetBps) || config.limitOffsetBps < 0 || config.limitOffsetBps >= 10_000)) {
    throw new Error("limitOffsetBps must be between 0 and 10000 (exclusive).");
  }
  const participation = config.maxVolumeParticipationPct ?? 100;
  if (!Number.isFinite(participation) || participation <= 0 || participation > 100) {
    throw new Error("maxVolumeParticipationPct must be between 0 and 100.");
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
 * Signals are calculated on completed bars and fill at the next bar open.
 * OHLC cannot reveal intrabar ordering: when both exits touch, stop wins;
 * for a target-only bar, adverse excursion is measured before target exit.
 */
export function runBacktest(
  candles: Candle[],
  config: BacktestConfig,
  strategy: BacktestStrategy = candleEngulfingStrategy,
): BacktestResult {
  validate(candles, config, strategy);
  const firstExecutionIndex = config.startIndex ?? strategy.lookbackBars;
  if (!Number.isInteger(firstExecutionIndex) ||
      firstExecutionIndex < strategy.lookbackBars ||
      firstExecutionIndex >= candles.length) {
    throw new Error("startIndex must be an integer between lookbackBars and the final candle index.");
  }
  const trades: BacktestTrade[] = [];
  const equityCurve: BacktestResult["equityCurve"] = [];
  let equity = config.initialCapital;
  let position: Position | null = null;
  let peak = equity;
  let maxDrawdown = 0;
  let exposureBars = 0;

  const updateDrawdown = (markedEquity: number) => {
    if (!Number.isFinite(markedEquity)) return;
    peak = Math.max(peak, markedEquity);
    if (peak > 0) maxDrawdown = Math.max(maxDrawdown, (peak - markedEquity) / peak);
  };

  const closePosition = (
    candle: Candle,
    rawPrice: number,
    reason: BacktestTrade["exitReason"],
  ) => {
    if (!position) return;
    const closing = position;
    const exitSide = closing.side === "LONG" ? "SELL" : "BUY";
    const exitPrice = slipped(rawPrice, exitSide, config.slippageBps);
    const direction = closing.side === "LONG" ? 1 : -1;
    const grossPnl = (exitPrice - closing.entryPrice) * closing.quantity * direction;
    const exitFee = exitPrice * closing.quantity * config.feeRate;
    const fees = closing.entryFee + exitFee;
    const netPnl = grossPnl - fees;
    equity += grossPnl - exitFee;
    trades.push({
      side: closing.side,
      entryTime: closing.entryTime,
      exitTime: candle.time,
      entryPrice: closing.entryPrice,
      exitPrice,
      quantity: closing.quantity,
      grossPnl,
      fees,
      netPnl,
      returnPct: closing.entryPrice > 0 ? netPnl / (closing.entryPrice * closing.quantity) : 0,
      exitReason: reason,
      entryOrderType: closing.entryOrderType,
      requestedQuantity: closing.requestedQuantity,
      filledPct: closing.filledPct,
    });
    position = null;
  };

  for (let i = firstExecutionIndex; i < candles.length; i += 1) {
    const candle = candles[i]!;
    // Give strategy code an immutable, bounded window of completed raw candles.
    // The current candle and all future candles are deliberately inaccessible.
    const completedHistory = Object.freeze(
      candles.slice(i - strategy.lookbackBars, i).map((bar) => Object.freeze({ ...bar })),
    );
    const signal = strategy.getSignal(completedHistory);
    const longSignal = signal === "LONG";
    const shortSignal = signal === "SHORT";

    const signalExit = position &&
      ((position.side === "LONG" && shortSignal) || (position.side === "SHORT" && longSignal));
    if (signalExit) {
      closePosition(candle, candle.open, "SIGNAL");
      // A gap through the signal exit is realized at the open and must enter
      // the drawdown series before any reverse position is opened.
      updateDrawdown(equity);
    }

    if (!position && (longSignal || (config.allowShort && shortSignal))) {
      const side = longSignal ? "LONG" : "SHORT";
      const entrySide = side === "LONG" ? "BUY" : "SELL";
      const entryOrderType = config.entryOrderType ?? "MARKET";
      const signalBar = completedHistory[completedHistory.length - 1]!;
      const limitOffset = (config.limitOffsetBps ?? 0) / 10_000;
      const limitPrice = side === "LONG"
        ? signalBar.close * (1 + limitOffset)
        : signalBar.close * (1 - limitOffset);
      const limitTouched = side === "LONG"
        ? candle.low <= limitPrice
        : candle.high >= limitPrice;
      const marketableAtOpen = side === "LONG" ? candle.open <= limitPrice : candle.open >= limitPrice;
      const limitCanFill = entryOrderType === "LIMIT" && (limitTouched || marketableAtOpen);
      if (entryOrderType === "MARKET" || limitCanFill) {
        const rawFillPrice = entryOrderType === "MARKET"
          ? candle.open
          : (side === "LONG" ? Math.min(candle.open, limitPrice) : Math.max(candle.open, limitPrice));
        const entryPrice = entryOrderType === "MARKET"
          ? slipped(rawFillPrice, entrySide, config.slippageBps)
          : rawFillPrice;
        const requestedQuantity = (equity * config.positionSize) / entryPrice;
        const volumeCapacity = config.maxVolumeParticipationPct === undefined
          ? Number.POSITIVE_INFINITY
          : candle.volume * (config.maxVolumeParticipationPct / 100);
        // Unfilled remainder is cancelled at candle close (IOC); no hidden queue assumption.
        const quantity = Math.min(requestedQuantity, volumeCapacity);
        const entryFee = entryPrice * quantity * config.feeRate;
        if (quantity > 0 && Number.isFinite(quantity) && entryFee < equity) {
          equity -= entryFee;
          position = {
            side,
            entryTime: candle.time,
            entryPrice,
            quantity,
            entryFee,
            requestedQuantity,
            entryOrderType,
            filledPct: requestedQuantity > 0 ? quantity / requestedQuantity : 0,
          };
        }
      }
    }

    const markAt = (rawPrice: number): number => {
      if (!position) return equity;
      const isLong = position.side === "LONG";
      const exitPrice = slipped(rawPrice, isLong ? "SELL" : "BUY", config.slippageBps);
      const unrealized = (exitPrice - position.entryPrice) * position.quantity * (isLong ? 1 : -1);
      const estimatedExitFee = exitPrice * position.quantity * config.feeRate;
      return equity + unrealized - estimatedExitFee;
    };

    let closedIntrabar = false;
    if (position) {
      const isLong = position.side === "LONG";
      const stop = config.stopLossPct === undefined ? null :
        position.entryPrice * (isLong ? 1 - config.stopLossPct : 1 + config.stopLossPct);
      const target = config.takeProfitPct === undefined ? null :
        position.entryPrice * (isLong ? 1 + config.takeProfitPct : 1 - config.takeProfitPct);
      const stopHit = stop !== null && (isLong ? candle.low <= stop : candle.high >= stop);
      const targetHit = target !== null && (isLong ? candle.high >= target : candle.low <= target);

      const stopFill = stop === null ? candle.open :
        (isLong ? Math.min(stop, candle.open) : Math.max(stop, candle.open));
      const targetFill = target === null ? candle.open :
        (isLong ? Math.max(target, candle.open) : Math.min(target, candle.open));

      if (stopHit) {
        // Stop-first is the explicit conservative rule for ambiguous OHLC bars.
        closePosition(candle, stopFill, "STOP_LOSS");
        updateDrawdown(equity);
        closedIntrabar = true;
      } else if (targetHit) {
        // If only the target is touched, OHLC still cannot tell whether price
        // visited the adverse extreme first. Count that excursion before exit.
        const adverseMark = markAt(isLong ? candle.low : candle.high);
        updateDrawdown(adverseMark);
        closePosition(candle, targetFill, "TAKE_PROFIT");
        updateDrawdown(equity);
        closedIntrabar = true;
      }
    }

    const hadExposure = position !== null || closedIntrabar;
    if (hadExposure) exposureBars += 1;

    let markedEquity = equity;
    if (position) {
      const isLong = position.side === "LONG";
      // For a still-open position, use the conservative high-water path:
      // favorable extreme first, then adverse extreme. This is an OHLC
      // estimate, not a claim about the actual tick sequence.
      const favorableMark = markAt(isLong ? candle.high : candle.low);
      const adverseMark = markAt(isLong ? candle.low : candle.high);
      updateDrawdown(favorableMark);
      updateDrawdown(adverseMark);
      markedEquity = markAt(candle.close);
      updateDrawdown(markedEquity);
    } else {
      markedEquity = equity;
      updateDrawdown(markedEquity);
    }
    equityCurve.push({ time: candle.time, equity: markedEquity });
  }

  if (position) {
    const lastCandle = candles[candles.length - 1]!;
    closePosition(lastCandle, lastCandle.close, "END_OF_DATA");
    updateDrawdown(equity);
  }

  if (equityCurve.length > 0) equityCurve[equityCurve.length - 1]!.equity = equity;
  const finalEquity = equity;
  const wins = trades.filter((trade) => trade.netPnl > 0);
  const losses = trades.filter((trade) => trade.netPnl < 0);
  const grossProfit = trades.reduce((sum, trade) => sum + Math.max(0, trade.grossPnl), 0);
  const grossLoss = trades.reduce((sum, trade) => sum + Math.max(0, -trade.grossPnl), 0);
  const netProfitFromWinners = wins.reduce((sum, trade) => sum + trade.netPnl, 0);
  const netLossFromLosers = Math.abs(losses.reduce((sum, trade) => sum + trade.netPnl, 0));
  const grossProfitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
  const netProfitFactor = netLossFromLosers > 0
    ? netProfitFromWinners / netLossFromLosers
    : netProfitFromWinners > 0 ? Infinity : 0;
  let currentWins = 0;
  let currentLosses = 0;
  let maxConsecutiveWins = 0;
  let maxConsecutiveLosses = 0;
  for (const trade of trades) {
    if (trade.netPnl > 0) {
      currentWins += 1;
      currentLosses = 0;
      maxConsecutiveWins = Math.max(maxConsecutiveWins, currentWins);
    } else if (trade.netPnl < 0) {
      currentLosses += 1;
      currentWins = 0;
      maxConsecutiveLosses = Math.max(maxConsecutiveLosses, currentLosses);
    } else {
      currentWins = 0;
      currentLosses = 0;
    }
  }
  const totalFees = trades.reduce((sum, trade) => sum + trade.fees, 0);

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
    profitFactor: netProfitFactor,
    grossProfitFactor,
    netProfitFactor,
    grossProfit,
    grossLoss,
    totalFees,
    averageWin: wins.length ? netProfitFromWinners / wins.length : 0,
    averageLoss: losses.length ? netLossFromLosers / losses.length : 0,
    expectancy: trades.length ? trades.reduce((sum, trade) => sum + trade.netPnl, 0) / trades.length : 0,
    averageTradeDuration: trades.length
      ? trades.reduce((sum, trade) => {
        const timestampScale = Math.abs(trade.entryTime) >= 1_000_000_000_000 ||
          Math.abs(trade.exitTime) >= 1_000_000_000_000 ? 1_000 : 1;
        return sum + (trade.exitTime - trade.entryTime) / timestampScale;
      }, 0) / trades.length
      : 0,
    maxConsecutiveWins,
    maxConsecutiveLosses,
    longTrades: trades.filter((trade) => trade.side === "LONG").length,
    shortTrades: trades.filter((trade) => trade.side === "SHORT").length,
    exposurePct: equityCurve.length ? exposureBars / equityCurve.length : 0,
    maxDrawdown,
  };
}
