import { useState } from "react";
import { safeStorage } from "../../lib/safe-storage.ts";
import { candleEngulfingStrategy, fingerprintCandles, runBacktest, runWalkForward, runMonteCarlo, type BacktestResult, type WalkForwardResult, type MonteCarloResult } from "../../services/backtest/index.ts";
import type { Candle } from "../../services/schemas.ts";

export function ScriptEditorPanel() {
  const [code, setCode] = useState(() => safeStorage.getItem("revanview-script-source") || "// Pine-style editor\n// Script execution is not enabled yet.\n\nindicator(\"My indicator\")\n");
  return (
    <div className="flex h-full min-h-[180px] flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-1.5 text-[10px] text-muted-foreground">
        <span>EDITOR · PINE-STYLE SOURCE</span>
        <span>Local draft · execution not enabled</span>
      </div>
      <textarea
        aria-label="Script editor"
        spellCheck={false}
        value={code}
        onChange={(event) => {
          setCode(event.target.value);
          safeStorage.setItem("revanview-script-source", event.target.value);
        }}
        className="min-h-0 flex-1 resize-none bg-background p-3 font-mono text-xs leading-5 text-foreground outline-none"
      />
    </div>
  );
}

type StrategyTesterPanelProps = {
  candles: Candle[];
  symbol: string;
  timeframe: string;
};

const currency = (value: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);

function formatCandleTime(value: number): string {
  // Lightweight Charts timestamps are seconds; some providers supply ms.
  const milliseconds = Math.abs(value) >= 1_000_000_000_000 ? value : value * 1000;
  return new Date(milliseconds).toLocaleString();
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(0)}s`;
  if (seconds < 3_600) return `${(seconds / 60).toFixed(1)}m`;
  if (seconds < 86_400) return `${(seconds / 3_600).toFixed(1)}h`;
  return `${(seconds / 86_400).toFixed(1)}d`;
}

function equityPolyline(points: BacktestResult["equityCurve"]): string {
  if (points.length === 0) return "";
  const min = points.reduce((value, point) => Math.min(value, point.equity), points[0]!.equity);
  const max = points.reduce((value, point) => Math.max(value, point.equity), points[0]!.equity);
  const range = max - min || 1;
  return points.map((point, index) => {
    const x = points.length === 1 ? 500 : (index / (points.length - 1)) * 1000;
    const y = 178 - ((point.equity - min) / range) * 150;
    return `${x},${y}`;
  }).join(" ");
}

export function StrategyTesterPanel({ candles, symbol, timeframe }: StrategyTesterPanelProps) {
  const [positionSize, setPositionSize] = useState(10);
  const [feeBps, setFeeBps] = useState(5);
  const [slippageBps, setSlippageBps] = useState(2);
  const [entryOrderType, setEntryOrderType] = useState<"MARKET" | "LIMIT">("MARKET");
  const [limitOffsetBps, setLimitOffsetBps] = useState(0);
  const [maxVolumeParticipationPct, setMaxVolumeParticipationPct] = useState(10);
  const [stopLossPct, setStopLossPct] = useState(2);
  const [takeProfitPct, setTakeProfitPct] = useState(4);
  const [allowShort, setAllowShort] = useState(false);
  const [trainBars, setTrainBars] = useState(500);
  const [testBars, setTestBars] = useState(100);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [walkForwardResult, setWalkForwardResult] = useState<WalkForwardResult | null>(null);
  const [walkForwardKey, setWalkForwardKey] = useState("");
  const [monteCarloResult, setMonteCarloResult] = useState<MonteCarloResult | null>(null);
  const [monteCarloKey, setMonteCarloKey] = useState("");
  const [resultKey, setResultKey] = useState("");
  const [resultConfigKey, setResultConfigKey] = useState("");
  const [error, setError] = useState("");
  const dataKey = `${symbol}:${timeframe}:${fingerprintCandles(candles)}`;
  const configKey = [candleEngulfingStrategy.id, positionSize, feeBps, slippageBps, entryOrderType, limitOffsetBps, maxVolumeParticipationPct, stopLossPct, takeProfitPct, allowShort].join(":");
  const walkForwardConfigKey = [dataKey, configKey, trainBars, testBars].join(":");
  const currentResult = resultKey === dataKey && resultConfigKey === configKey ? result : null;
  const currentWalkForwardResult = walkForwardKey === walkForwardConfigKey ? walkForwardResult : null;
  const monteCarloConfigKey = [dataKey, configKey, "1000", "12345"].join(":");
  const currentMonteCarloResult = monteCarloKey === monteCarloConfigKey ? monteCarloResult : null;

  const run = () => {
    try {
      setError("");
      const nextResult = runBacktest(candles, {
        initialCapital: 10_000,
        positionSize: positionSize / 100,
        feeRate: feeBps / 10_000,
        slippageBps,
        entryOrderType,
        limitOffsetBps,
        maxVolumeParticipationPct,
        stopLossPct: stopLossPct > 0 ? stopLossPct / 100 : undefined,
        takeProfitPct: takeProfitPct > 0 ? takeProfitPct / 100 : undefined,
        allowShort,
      }, candleEngulfingStrategy);
      setResult(nextResult);
      setResultKey(dataKey);
      setResultConfigKey(configKey);
    } catch (cause) {
      setResult(null);
      setError(cause instanceof Error ? cause.message : "Backtest could not be completed.");
    }
  };

  const runWalkForwardEvaluation = () => {
    try {
      setError("");
      const evaluation = runWalkForward(candles, {
        initialCapital: 10_000,
        positionSize: positionSize / 100,
        feeRate: feeBps / 10_000,
        slippageBps,
        entryOrderType,
        limitOffsetBps,
        maxVolumeParticipationPct,
        stopLossPct: stopLossPct > 0 ? stopLossPct / 100 : undefined,
        takeProfitPct: takeProfitPct > 0 ? takeProfitPct / 100 : undefined,
        allowShort,
      }, { trainBars, testBars }, candleEngulfingStrategy);
      setWalkForwardResult(evaluation);
      setWalkForwardKey(walkForwardConfigKey);
    } catch (cause) {
      setWalkForwardResult(null);
      setError(cause instanceof Error ? cause.message : "Walk-forward evaluation could not be completed.");
    }
  };

  const runMonteCarloEvaluation = () => {
    if (!currentResult) return;
    try {
      setError("");
      const evaluation = runMonteCarlo(currentResult, { simulations: 1_000, seed: 12_345 });
      setMonteCarloResult(evaluation);
      setMonteCarloKey(monteCarloConfigKey);
    } catch (cause) {
      setMonteCarloResult(null);
      setError(cause instanceof Error ? cause.message : "Monte Carlo analysis could not be completed.");
    }
  };

  const metrics = currentResult ? [
    ["Net profit", currency(currentResult.netProfit)],
    ["Win rate", (currentResult.winRate * 100).toFixed(1) + "%"],
    ["Net profit factor", Number.isFinite(currentResult.netProfitFactor) ? currentResult.netProfitFactor.toFixed(2) : "∞"],
    ["Gross profit factor", Number.isFinite(currentResult.grossProfitFactor) ? currentResult.grossProfitFactor.toFixed(2) : "∞"],
    ["Max drawdown", (currentResult.maxDrawdown * 100).toFixed(2) + "%"],
    ["Trades", String(currentResult.totalTrades)],
    ["Final equity", currency(currentResult.finalEquity)],
    ["Total fees", currency(currentResult.totalFees)],
    ["Average win", currency(currentResult.averageWin)],
    ["Average loss", currency(currentResult.averageLoss)],
    ["Expectancy / trade", currency(currentResult.expectancy)],
    ["Average duration", formatDuration(currentResult.averageTradeDuration)],
    ["Long / Short", `${currentResult.longTrades} / ${currentResult.shortTrades}`],
    ["Exposure", (currentResult.exposurePct * 100).toFixed(1) + "%"],
    ["Max win / loss streak", `${currentResult.maxConsecutiveWins} / ${currentResult.maxConsecutiveLosses}`],
  ] : [];

  return (
    <div className="flex h-full min-h-[180px] flex-col gap-3 overflow-auto p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-semibold">{candleEngulfingStrategy.name} backtest</div>
          <div className="text-[10px] text-muted-foreground">{symbol} · {timeframe} · {candles.length} candles · {entryOrderType.toLowerCase()} entry</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={run} disabled={candles.length === 0} className="rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-40">
            Run backtest
          </button>
          <button onClick={runWalkForwardEvaluation} disabled={candles.length <= trainBars} className="rounded border border-border px-3 py-1.5 font-medium disabled:opacity-40">
            Run OOS validation
          </button>
          <button onClick={runMonteCarloEvaluation} disabled={!currentResult} className="rounded border border-border px-3 py-1.5 font-medium disabled:opacity-40">
            Run Monte Carlo
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        {[
          { label: "Position %", value: positionSize, set: setPositionSize, min: 1, max: 100 },
          { label: "Fee (bps)", value: feeBps, set: setFeeBps, min: 0, max: 500 },
          { label: "Slippage (bps)", value: slippageBps, set: setSlippageBps, min: 0, max: 1000 },
          { label: "Stop loss %", value: stopLossPct, set: setStopLossPct, min: 0, max: 99 },
          { label: "Take profit %", value: takeProfitPct, set: setTakeProfitPct, min: 0, max: 99 },
        ].map((field) => (
          <label key={field.label} className="flex flex-col gap-1 text-[10px] text-muted-foreground">
            {field.label}
            <input type="number" min={field.min} max={field.max} value={field.value}
              onChange={(event) => field.set(Number(event.target.value))}
              className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-xs text-foreground" />
          </label>
        ))}
        <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
          OOS train bars
          <input type="number" min={1} max={100000} value={trainBars}
            onChange={(event) => setTrainBars(Math.floor(Math.max(1, Number(event.target.value) || 1)))}
            className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-xs text-foreground" />
        </label>
        <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
          OOS test bars
          <input type="number" min={1} max={100000} value={testBars}
            onChange={(event) => setTestBars(Math.floor(Math.max(1, Number(event.target.value) || 1)))}
            className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-xs text-foreground" />
        </label>
        <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
          Entry order
          <select value={entryOrderType} onChange={(event) => setEntryOrderType(event.target.value as "MARKET" | "LIMIT")}
            className="h-7 w-full rounded border border-border bg-background px-2 text-xs text-foreground">
            <option value="MARKET">Market</option>
            <option value="LIMIT">Limit · one-bar IOC</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
          Limit offset (bps)
          <input type="number" min={0} max={9999} value={limitOffsetBps}
            onChange={(event) => setLimitOffsetBps(Math.max(0, Math.min(9999, Number(event.target.value) || 0)))}
            disabled={entryOrderType !== "LIMIT"}
            className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-xs text-foreground disabled:opacity-40" />
        </label>
        <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
          Max volume participation %
          <input type="number" min={1} max={100} value={maxVolumeParticipationPct}
            onChange={(event) => setMaxVolumeParticipationPct(Math.max(1, Math.min(100, Number(event.target.value) || 1)))}
            className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-xs text-foreground" />
        </label>
        <label className="flex items-end gap-2 text-[10px] text-muted-foreground">
          <input type="checkbox" checked={allowShort} onChange={(event) => setAllowShort(event.target.checked)} />
          Allow shorts
        </label>
      </div>

      {result && !currentResult && !error && <div className="text-[10px] text-muted-foreground">Chart data or backtest parameters changed. Run the backtest again to refresh these results.</div>}
      {error && <div role="alert" className="rounded border border-destructive/40 px-2 py-1.5 text-destructive">{error}</div>}
      {!currentResult && !error && <div className="text-[10px] text-muted-foreground">Run the candle-engulfing price-action simulation. Initial capital: $10,000. Fees and slippage are applied to simulated fills.</div>}

      {currentMonteCarloResult && (
        <section className="rounded border border-border p-2" aria-label="Monte Carlo trade bootstrap results">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">Monte Carlo · Trade bootstrap</span>
            <span className="text-[10px] text-muted-foreground">{currentMonteCarloResult.simulations.toLocaleString()} simulations · seed {currentMonteCarloResult.seed} · {currentMonteCarloResult.sampleSize} trades / path</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Ending equity · median", currency(currentMonteCarloResult.endingEquity.median)],
              ["Ending equity · 5th pct", currency(currentMonteCarloResult.endingEquity.p5)],
              ["Ending equity · 95th pct", currency(currentMonteCarloResult.endingEquity.p95)],
              ["Ending equity · mean", currency(currentMonteCarloResult.endingEquity.mean)],
              ["Max DD · median", (currentMonteCarloResult.maxDrawdownPct.median * 100).toFixed(2) + "%"],
              ["Max DD · 95th pct", (currentMonteCarloResult.maxDrawdownPct.p95 * 100).toFixed(2) + "%"],
              ["Probability of loss", (currentMonteCarloResult.probabilityOfLossPct * 100).toFixed(1) + "%"],
              ["Probability DD > 20%", (currentMonteCarloResult.probabilityOfDrawdownOver20Pct * 100).toFixed(1) + "%"],
            ].map(([label, value]) => (
              <div key={label} className="rounded border border-border px-2 py-1.5">
                <div className="text-[10px] text-muted-foreground">{label}</div>
                <div className="font-mono font-semibold">{value}</div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">Trade outcomes are sampled with replacement and compounded using the configured position fraction. This is a close-to-close trade-sequence bootstrap; it does not model intratrade drawdown, changing market regimes, serial dependence, or altered live execution.</p>
        </section>
      )}
      {currentWalkForwardResult && (
        <section className="rounded border border-border p-2" aria-label="Walk-forward out-of-sample results">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">Walk-forward · Out-of-sample</span>
            <span className="text-[10px] text-muted-foreground">{currentWalkForwardResult.outOfSample.foldCount} chronological folds · {trainBars} warm-up / {testBars} test bars</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["OOS net P&L", currency(currentWalkForwardResult.outOfSample.netProfit)],
              ["OOS win rate", (currentWalkForwardResult.outOfSample.winRate * 100).toFixed(1) + "%"],
              ["OOS net PF", Number.isFinite(currentWalkForwardResult.outOfSample.netProfitFactor) ? currentWalkForwardResult.outOfSample.netProfitFactor.toFixed(2) : "∞"],
              ["OOS trades", String(currentWalkForwardResult.outOfSample.totalTrades)],
              ["Avg fold return", (currentWalkForwardResult.outOfSample.averageFoldReturnPct * 100).toFixed(2) + "%"],
              ["Worst fold DD", (currentWalkForwardResult.outOfSample.worstFoldDrawdown * 100).toFixed(2) + "%"],
              ["OOS fees", currency(currentWalkForwardResult.outOfSample.totalFees)],
              ["Avg net / trade", currency(currentWalkForwardResult.outOfSample.averageTradeNetPnl)],
            ].map(([label, value]) => (
              <div key={label} className="rounded border border-border px-2 py-1.5">
                <div className="text-[10px] text-muted-foreground">{label}</div>
                <div className="font-mono font-semibold">{value}</div>
              </div>
            ))}
          </div>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[460px] text-[10px]">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border text-left"><th className="py-1">Fold</th><th>Test start</th><th>Test end</th><th>Trades</th><th>Net P&L</th><th>Max DD</th></tr>
              </thead>
              <tbody>
                {currentWalkForwardResult.folds.map((fold) => (
                  <tr key={fold.index} className="border-b border-border/50">
                    <td className="py-1">{fold.index}</td>
                    <td>{formatCandleTime(fold.testStartTime)}</td>
                    <td>{formatCandleTime(fold.testEndTime)}</td>
                    <td>{fold.result.totalTrades}</td>
                    <td className="font-mono">{currency(fold.result.netProfit)}</td>
                    <td className="font-mono">{(fold.result.maxDrawdown * 100).toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">Each fold starts with the configured initial capital and closes any open position at its final test candle. The strategy is fixed across folds; the warm-up window supplies signal history and does not train or optimize parameters.</p>
        </section>
      )}
      {currentResult && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
            {metrics.map(([label, value]) => (
              <div key={label} className="rounded border border-border px-2 py-1.5">
                <div className="text-[10px] text-muted-foreground">{label}</div>
                <div className="font-mono font-semibold">{value}</div>
              </div>
            ))}
          </div>
          <section aria-label="Backtest equity curve" className="rounded border border-border p-2">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[10px] font-semibold">Equity curve</span>
              <span className="font-mono text-[10px] text-muted-foreground">{currency(currentResult.initialCapital)} → {currency(currentResult.finalEquity)}</span>
            </div>
            <svg viewBox="0 0 1000 200" role="img" aria-label="Backtest equity over time" className="h-32 w-full overflow-visible text-primary">
              <line x1="0" y1="178" x2="1000" y2="178" stroke="currentColor" strokeOpacity="0.18" strokeDasharray="4 6" />
              <polyline points={equityPolyline(currentResult.equityCurve)} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
          </section>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[10px]">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border text-left">
                  <th className="py-1">Side</th><th>Entry</th><th>Exit</th><th>Entry type</th><th>Fill %</th><th>Entry price</th><th>Exit price</th><th>Gross P&L</th><th>Fees</th><th>Net P&L</th><th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {currentResult.trades.slice(-20).reverse().map((trade, index) => (
                  <tr key={trade.entryTime + "-" + index} className="border-b border-border/50">
                    <td className={trade.side === "LONG" ? "py-1 text-buy" : "py-1 text-sell"}>{trade.side}</td>
                    <td>{formatCandleTime(trade.entryTime)}</td>
                    <td>{formatCandleTime(trade.exitTime)}</td>
                    <td>{trade.entryOrderType}</td>
                    <td className="font-mono">{(trade.filledPct * 100).toFixed(1)}%</td>
                    <td className="font-mono">{trade.entryPrice.toFixed(4)}</td>
                    <td className="font-mono">{trade.exitPrice.toFixed(4)}</td>
                    <td className={trade.grossPnl >= 0 ? "font-mono text-success" : "font-mono text-destructive"}>{currency(trade.grossPnl)}</td>
                    <td className="font-mono">{currency(trade.fees)}</td>
                    <td className={trade.netPnl >= 0 ? "font-mono text-success" : "font-mono text-destructive"}>{currency(trade.netPnl)}</td>
                    <td>{trade.exitReason.replaceAll("_", " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[10px] text-muted-foreground">Showing the latest 20 of {currentResult.totalTrades} trades. Signals use a two-candle engulfing price-action rule inside the independent backtest engine. Chart indicators are not imported, called, or used by Backtest. OHLC drawdown is an estimate because candles do not reveal tick order. Entry fills are volume-capped; unfilled IOC quantity is cancelled. Exit liquidity and tick-level fills are not modeled. Pine Script execution and parameter optimization are not included.</div>
        </>
      )}
    </div>
  );
}
