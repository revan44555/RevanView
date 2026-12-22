import type { Candle } from "../schemas.ts";

export type BacktestStrategy = "SMA_CROSSOVER" | "EMA_CROSSOVER" | "RSI_MEAN_REVERSION";

export type BacktestConfig = {
  strategy?: BacktestStrategy;
  rsiPeriod?: number;
  rsiOversold?: number;
  rsiOverbought?: number;
  initialCapital: number;
  fastPeriod: number;
  slowPeriod: number;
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

function validate(candles: Candle[], config: BacktestConfig): void {
  const strategy = config.strategy ?? "SMA_CROSSOVER";
  const minimumCandles = strategy === "RSI_MEAN_REVERSION"
    ? (config.rsiPeriod ?? 14) + 2
    : config.slowPeriod + 2;
  if (!Array.isArray(candles) || candles.length < minimumCandles) {
    throw new Error(strategy === "RSI_MEAN_REVERSION"
      ? "Not enough candles for the selected RSI period."
      : "Not enough candles for the selected slow moving-average period.");
  }
  if (strategy !== "RSI_MEAN_REVERSION" &&
      (!Number.isInteger(config.fastPeriod) || !Number.isInteger(config.slowPeriod) ||
       config.fastPeriod < 2 || config.slowPeriod <= config.fastPeriod)) {
    throw new Error("Periods must be integers and slowPeriod must be greater than fastPeriod.");
  }
  if (strategy === "RSI_MEAN_REVERSION") {
    const period = config.rsiPeriod ?? 14;
    const oversold = config.rsiOversold ?? 30;
    const overbought = config.rsiOverbought ?? 70;
    if (!Number.isInteger(period) || period < 2 || period >= candles.length ||
        !Number.isFinite(oversold) || !Number.isFinite(overbought) ||
        oversold <= 0 || overbought >= 100 || oversold >= overbought) {
      throw new Error("RSI requires a valid period and thresholds: 0 < oversold < overbought < 100.");
    }
  }
  if (!Number.isFinite(config.initialCapital) || config.initialCapital <= 0) {
    throw new Error("Initial capital must be positive.");
  }
  if (!Number.isFinite(config.positionSize) || config.positionSize <= 0 || config.positionSize > 1) {
    throw new Error("positionSize must be between 0 and 1.");
  }
  if (!Number.isFinite(config.feeRate) || config.feeRate < 0 || config.feeRate >= 1) {
    throw new Error("feeRate must be between 0 and 1.");
  }
  if (!Number.isFinite(config.slippageBps) || config.slippageBps < 0 || config.slippageBps > 10_000) {
    throw new Error("slippageBps must be between 0 and 10000.");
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

function sma(values: number[], end: number, period: number): number {
  let total = 0;
  for (let i = end - period + 1; i <= end; i += 1) total += values[i]!;
  return total / period;
}

function emaSeries(values: number[], period: number): number[] {
  const result = new Array<number>(values.length);
  const alpha = 2 / (period + 1);
  let previous = values[0]!;
  for (let i = 0; i < values.length; i += 1) {
    previous = i === 0 ? values[i]! : values[i]! * alpha + previous * (1 - alpha);
    result[i] = previous;
  }
  return result;
}

function rsiSeries(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length <= period) return result;
  let averageGain = 0;
  let averageLoss = 0;
  for (let i = 1; i <= period; i += 1) {
    const change = values[i]! - values[i - 1]!;
    averageGain += Math.max(change, 0);
    averageLoss += Math.max(-change, 0);
  }
  averageGain /= period;
  averageLoss /= period;
  const current = () => averageLoss === 0 ? 100 :
    averageGain === 0 ? 0 : 100 - 100 / (1 + averageGain / averageLoss);
  result[period] = current();
  for (let i = period + 1; i < values.length; i += 1) {
    const change = values[i]! - values[i - 1]!;
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
    result[i] = current();
  }
  return result;
}

function slipped(price: number, side: "BUY" | "SELL", bps: number): number {
  const rate = bps / 10_000;
  return price * (side === "BUY" ? 1 + rate : 1 - rate);
}

/**
 * Deterministic strategy backtest (SMA/EMA crossover or RSI mean reversion).
 * Signals are calculated on candle close and orders fill at the NEXT candle open,
 * preventing look-ahead bias. Stops/targets use OHLC ranges and assume the
 * adverse stop executes first when both levels are touched in one candle.
 */
export function runBacktest(candles: Candle[], config: BacktestConfig): BacktestResult {
  validate(candles, config);
  const closes = candles.map((c) => c.close);
  const strategy = config.strategy ?? "SMA_CROSSOVER";
  const fastValues = strategy === "EMA_CROSSOVER" ? emaSeries(closes, config.fastPeriod) : null;
  const slowValues = strategy === "EMA_CROSSOVER" ? emaSeries(closes, config.slowPeriod) : null;
  const rsiValues = strategy === "RSI_MEAN_REVERSION" ? rsiSeries(closes, config.rsiPeriod ?? 14) : null;
  const firstSignalIndex = strategy === "RSI_MEAN_REVERSION"
    ? (config.rsiPeriod ?? 14) + 1
    : config.slowPeriod + 1;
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

  for (let i = firstSignalIndex; i < candles.length; i += 1) {
    const candle = candles[i]!;
    // Use only completed bars through i - 1; execute the resulting signal
    // at this candle's open so no current-bar close leaks into the fill.
    let crossUp = false;
    let crossDown = false;
    if (strategy === "RSI_MEAN_REVERSION") {
      const previousRsi = rsiValues?.[i - 2];
      const currentRsi = rsiValues?.[i - 1];
      const oversold = config.rsiOversold ?? 30;
      const overbought = config.rsiOverbought ?? 70;
      if (previousRsi !== null && previousRsi !== undefined &&
          currentRsi !== null && currentRsi !== undefined) {
        crossUp = previousRsi <= oversold && currentRsi > oversold;
        crossDown = previousRsi >= overbought && currentRsi < overbought;
      }
    } else {
      const previousFast = strategy === "EMA_CROSSOVER"
        ? fastValues![i - 2]! : sma(closes, i - 2, config.fastPeriod);
      const previousSlow = strategy === "EMA_CROSSOVER"
        ? slowValues![i - 2]! : sma(closes, i - 2, config.slowPeriod);
      const currentFast = strategy === "EMA_CROSSOVER"
        ? fastValues![i - 1]! : sma(closes, i - 1, config.fastPeriod);
      const currentSlow = strategy === "EMA_CROSSOVER"
        ? slowValues![i - 1]! : sma(closes, i - 1, config.slowPeriod);
      crossUp = previousFast <= previousSlow && currentFast > currentSlow;
      crossDown = previousFast >= previousSlow && currentFast < currentSlow;
    }

    // A confirmed opposite crossover is known before this candle opens:
    // close at the open, then reverse immediately when shorting is enabled.
    const signalExit = position &&
      ((position.side === "LONG" && crossDown) || (position.side === "SHORT" && crossUp));
    if (signalExit) closePosition(candle, candle.open, "SIGNAL");

    if (!position && (crossUp || (config.allowShort && crossDown))) {
      const side = crossUp ? "LONG" : "SHORT";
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

/** Backward-compatible name for callers using the original SMA engine API. */
export const runSmaBacktest = runBacktest;
