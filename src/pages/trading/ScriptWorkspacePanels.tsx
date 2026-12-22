import { useEffect, useMemo, useRef, useState } from "react";
import { safeStorage } from "../../lib/safe-storage.ts";
import { api } from "../../services/api.ts";
import {
  candleEngulfingStrategy,
  fingerprintCandles,
  type BacktestConfig,
  type BacktestResult,
  type WalkForwardConfig,
  type WalkForwardResult,
  type MonteCarloResult,
} from "../../services/backtest/index.ts";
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

type HistoricalBacktestData = {
  symbol: string;
  timeframe: string;
  fromDate: string;
  toDate: string;
  candles: Candle[];
};

function localDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function defaultBacktestRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 90);
  return { from: localDateInputValue(from), to: localDateInputValue(to) };
}

type WorkerRequest =
  | { id: number; kind: "run"; candles: Candle[]; config: BacktestConfig }
  | { id: number; kind: "walk-forward"; candles: Candle[]; config: BacktestConfig; walkForward: WalkForwardConfig }
  | { id: number; kind: "monte-carlo"; result: BacktestResult };

type WorkerTask =
  | { kind: "run"; candles: Candle[]; config: BacktestConfig }
  | { kind: "walk-forward"; candles: Candle[]; config: BacktestConfig; walkForward: WalkForwardConfig }
  | { kind: "monte-carlo"; result: BacktestResult };
type WorkerResponse = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };
type PendingTask = { resolve: (value: unknown) => void; reject: (reason: Error) => void };

const currency = (value: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);

function formatCandleTime(value: number): string {
  const milliseconds = Math.abs(value) >= 1_000_000_000_000 ? value : value * 1000;
  return new Date(milliseconds).toLocaleString();
}

function equityPolyline(points: BacktestResult["equityCurve"]): string {
  if (points.length === 0) return "";
  const min = points.reduce((value, point) => Math.min(value, point.equity), points[0]!.equity);
  const max = points.reduce((value, point) => Math.max(value, point.equity), points[0]!.equity);
  const range = max - min || 1;
  return points.map((point, index) => {
    const x = points.length === 1 ? 500 : (index / (points.length - 1)) * 1000;
    const y = 178 - ((point.equity - min) / range) * 150;
    return x + "," + y;
  }).join(" ");
}

export function StrategyTesterPanel({ candles: chartCandles, symbol, timeframe }: StrategyTesterPanelProps) {
  const initialRange = useMemo(defaultBacktestRange, []);
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [historicalData, setHistoricalData] = useState<HistoricalBacktestData | null>(null);
  const [rangeLoadingKey, setRangeLoadingKey] = useState<string | null>(null);
  const rangeRequestId = useRef(0);
  const rangeLoading = rangeLoadingKey === symbol + ":" + timeframe;
  const activeHistoricalData =
    historicalData?.symbol === symbol && historicalData.timeframe === timeframe ? historicalData : null;
  const candles = activeHistoricalData?.candles ?? chartCandles;
  const [positionSize, setPositionSize] = useState(10);
  const [feeBps, setFeeBps] = useState(5);
  const [slippageBps, setSlippageBps] = useState(2);
  const [stopLossPct, setStopLossPct] = useState(2);
  const [takeProfitPct, setTakeProfitPct] = useState(4);
  const [allowShort, setAllowShort] = useState(false);
  const [entryOrderType, setEntryOrderType] = useState<"MARKET" | "LIMIT">("MARKET");
  const [limitOffsetBps, setLimitOffsetBps] = useState(0);
  const [applyVolumeCap, setApplyVolumeCap] = useState(false);
  const [maxVolumeParticipationPct, setMaxVolumeParticipationPct] = useState(10);
  const [trainBars, setTrainBars] = useState(500);
  const [testBars, setTestBars] = useState(100);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [activeView, setActiveView] = useState<"overview" | "trades" | "validation">("overview");
  const [busy, setBusy] = useState<"backtest" | "walk-forward" | "monte-carlo" | null>(null);
  const [workerReady, setWorkerReady] = useState(false);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [walkForwardResult, setWalkForwardResult] = useState<WalkForwardResult | null>(null);
  const [walkForwardKey, setWalkForwardKey] = useState("");
  const [monteCarloResult, setMonteCarloResult] = useState<MonteCarloResult | null>(null);
  const [monteCarloKey, setMonteCarloKey] = useState("");
  const [resultKey, setResultKey] = useState("");
  const [resultConfigKey, setResultConfigKey] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    rangeRequestId.current += 1;
    queueMicrotask(() => setRangeLoadingKey(null));
  }, [symbol, timeframe]);
  const workerRef = useRef<Worker | null>(null);
  const pendingRef = useRef<Map<number, PendingTask>>(new Map());
  const taskIdRef = useRef(0);

  useEffect(() => () => {
    // The tester can remain mounted inside a hidden mobile sheet. Do not start
    // a worker until the user actually runs a simulation.
    workerRef.current?.terminate();
    workerRef.current = null;
    for (const pending of pendingRef.current.values()) pending.reject(new Error("Backtest panel closed."));
    pendingRef.current.clear();
  }, []);

  const execute = <T,>(request: WorkerTask): Promise<T> => {
    let worker = workerRef.current;
    if (!worker) {
      try {
        worker = new Worker(new URL("../../services/backtest/backtest.worker.ts", import.meta.url), { type: "module" });
      } catch (cause) {
        const failure = cause instanceof Error ? cause : new Error("This browser could not start the backtest worker.");
        setError(failure.message);
        return Promise.reject(failure);
      }
      workerRef.current = worker;
      setWorkerReady(true);
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const response = event.data;
        const pending = pendingRef.current.get(response.id);
        if (!pending) return;
        pendingRef.current.delete(response.id);
        if (response.ok) pending.resolve(response.result);
        else pending.reject(new Error(response.error));
      };
      worker.onerror = () => {
        const failure = new Error("Backtest worker stopped unexpectedly. Reload the tester and try again.");
        for (const pending of pendingRef.current.values()) pending.reject(failure);
        pendingRef.current.clear();
        workerRef.current?.terminate();
        workerRef.current = null;
        setWorkerReady(false);
      };
    }
    const id = ++taskIdRef.current;
    return new Promise<T>((resolve, reject) => {
      pendingRef.current.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      worker.postMessage({ ...request, id } as WorkerRequest);
    });
  };

  const candleFingerprint = useMemo(() => fingerprintCandles(candles), [candles]);
  const loadHistoricalRange = async () => {
    if (!fromDate || !toDate || fromDate > toDate) {
      setError("Choose a valid start date that is not after the end date.");
      return;
    }
    const requestId = ++rangeRequestId.current;
    const requestedSymbol = symbol;
    const requestedTimeframe = timeframe;
    const fromMs = new Date(`${fromDate}T00:00:00`).getTime();
    const toMs = new Date(`${toDate}T00:00:00`).getTime() + 24 * 60 * 60 * 1000;
    setRangeLoadingKey(requestedSymbol + ":" + requestedTimeframe);
    setError("");
    try {
      const payload = await api.getCandlesWithMeta(requestedSymbol, requestedTimeframe, undefined, { fromMs, toMs });
      if (requestId !== rangeRequestId.current) return;
      const orderedCandles = payload.candles.slice().sort((left, right) => left.time - right.time);
      const uniqueCandles = orderedCandles.filter((candle, index) =>
        index === 0 || candle.time !== orderedCandles[index - 1]!.time,
      );
      setHistoricalData({
        symbol: requestedSymbol,
        timeframe: requestedTimeframe,
        fromDate,
        toDate,
        candles: uniqueCandles,
      });
      setResult(null);
      setResultKey("");
      setResultConfigKey("");
      setWalkForwardKey("");
      setMonteCarloKey("");
      setActiveView("overview");
      if (uniqueCandles.length === 0) {
        setError("No candles were returned for this date range. Try a wider range or another timeframe.");
      }
    } catch (cause) {
      if (requestId !== rangeRequestId.current) return;
      setError(cause instanceof Error ? cause.message : "Historical candles could not be loaded.");
    } finally {
      if (requestId === rangeRequestId.current) setRangeLoadingKey(null);
    }
  };
  const useChartHistory = () => {
    rangeRequestId.current += 1;
    setHistoricalData(null);
    setError("");
    setResult(null);
    setResultKey("");
    setResultConfigKey("");
    setWalkForwardKey("");
    setMonteCarloKey("");
    setActiveView("overview");
  };
  const dataKey = [symbol, timeframe, candleFingerprint].join(":");
  const configKey = [
    candleEngulfingStrategy.id, positionSize, feeBps, slippageBps, stopLossPct,
    takeProfitPct, allowShort, entryOrderType, limitOffsetBps,
    applyVolumeCap ? maxVolumeParticipationPct : "no-volume-cap",
  ].join(":");
  const walkForwardConfigKey = [dataKey, configKey, trainBars, testBars].join(":");
  const monteCarloConfigKey = [dataKey, configKey, "1000", "12345"].join(":");
  const currentResult = resultKey === dataKey && resultConfigKey === configKey ? result : null;
  const currentWalkForwardResult = walkForwardKey === walkForwardConfigKey ? walkForwardResult : null;
  const currentMonteCarloResult = monteCarloKey === monteCarloConfigKey ? monteCarloResult : null;
  const minBars = candleEngulfingStrategy.lookbackBars + 1;
  const zeroVolumeBars = candles.filter((candle) => !Number.isFinite(candle.volume) || candle.volume <= 0).length;
  const allVolumeMissing = candles.length > 0 && zeroVolumeBars === candles.length;

  const buildConfig = (): BacktestConfig => ({
    initialCapital: 10_000,
    positionSize: positionSize / 100,
    feeRate: feeBps / 10_000,
    slippageBps,
    entryOrderType,
    limitOffsetBps,
    maxVolumeParticipationPct: applyVolumeCap ? maxVolumeParticipationPct : undefined,
    stopLossPct: stopLossPct > 0 ? stopLossPct / 100 : undefined,
    takeProfitPct: takeProfitPct > 0 ? takeProfitPct / 100 : undefined,
    allowShort,
  });

  const run = async () => {
    setBusy("backtest");
    setError("");
    try {
      const nextResult = await execute<BacktestResult>({ kind: "run", candles, config: buildConfig() });
      setResult(nextResult);
      setResultKey(dataKey);
      setResultConfigKey(configKey);
      setWalkForwardKey("");
      setMonteCarloKey("");
      setActiveView("overview");
    } catch (cause) {
      setResult(null);
      setError(cause instanceof Error ? cause.message : "Backtest could not be completed.");
    } finally {
      setBusy(null);
    }
  };

  const runWalkForwardEvaluation = async () => {
    setBusy("walk-forward");
    setError("");
    try {
      const evaluation = await execute<WalkForwardResult>({
        kind: "walk-forward",
        candles,
        config: buildConfig(),
        walkForward: { trainBars, testBars },
      });
      setWalkForwardResult(evaluation);
      setWalkForwardKey(walkForwardConfigKey);
      setActiveView("validation");
    } catch (cause) {
      setWalkForwardResult(null);
      setError(cause instanceof Error ? cause.message : "Walk-forward evaluation could not be completed.");
    } finally {
      setBusy(null);
    }
  };

  const runMonteCarloEvaluation = async () => {
    if (!currentResult) return;
    setBusy("monte-carlo");
    setError("");
    try {
      const evaluation = await execute<MonteCarloResult>({ kind: "monte-carlo", result: currentResult });
      setMonteCarloResult(evaluation);
      setMonteCarloKey(monteCarloConfigKey);
      setActiveView("validation");
    } catch (cause) {
      setMonteCarloResult(null);
      setError(cause instanceof Error ? cause.message : "Monte Carlo analysis could not be completed.");
    } finally {
      setBusy(null);
    }
  };

  const metrics = currentResult ? [
    ["Net profit", currency(currentResult.netProfit)],
    ["Return", (currentResult.netProfitPct * 100).toFixed(2) + "%"],
    ["Win rate", (currentResult.winRate * 100).toFixed(1) + "%"],
    ["Profit factor", Number.isFinite(currentResult.netProfitFactor) ? currentResult.netProfitFactor.toFixed(2) : "∞"],
    ["Max drawdown", (currentResult.maxDrawdown * 100).toFixed(2) + "%"],
    ["Trades", String(currentResult.totalTrades)],
    ["Final equity", currency(currentResult.finalEquity)],
    ["Fees", currency(currentResult.totalFees)],
  ] : [];

  const inputClass = "mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 font-mono text-sm text-foreground outline-none focus:border-primary";
  const labelClass = "block min-w-0 text-xs text-muted-foreground";

  return (
    <div className="flex h-full min-h-[360px] min-w-0 flex-col gap-4 overflow-y-auto overscroll-contain bg-background p-3 pb-6 text-sm sm:p-4 lg:p-5">
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 sm:p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-foreground sm:text-lg">Strategy Tester</h2>
            <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[10px] font-medium text-muted-foreground">Candle engulfing</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{symbol} · {timeframe} · {candles.length.toLocaleString()} loaded candles · $10,000 virtual capital</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {activeHistoricalData
              ? `Independent history · ${activeHistoricalData.fromDate} to ${activeHistoricalData.toDate}`
              : "Uses chart-loaded history"} · Raw OHLCV candles only; chart indicators are not used.
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={!workerReady || busy !== null || candles.length < minBars}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
        >
          {busy === "backtest" ? "Running backtest…" : "Run backtest"}
        </button>
      </header>

      <section className="rounded-xl border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-foreground">Historical data range</h3>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Fetch candles independently of the chart's visible history for {symbol} · {timeframe}.
            </p>
          </div>
          <span className="rounded-md bg-secondary px-2 py-1 text-[10px] text-muted-foreground">
            {activeHistoricalData ? "Custom date range" : "Chart history"}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
          <label className={labelClass}>Start date
            <input aria-label="Backtest start date" className={inputClass} type="date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} />
          </label>
          <label className={labelClass}>End date
            <input aria-label="Backtest end date" className={inputClass} type="date" value={toDate} min={fromDate || undefined} max={localDateInputValue(new Date())} onChange={(event) => setToDate(event.target.value)} />
          </label>
          <button type="button" onClick={loadHistoricalRange} disabled={rangeLoading || !fromDate || !toDate || fromDate > toDate} className="min-h-10 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-45">
            {rangeLoading ? "Loading candles…" : "Load date range"}
          </button>
          {activeHistoricalData && (
            <button type="button" onClick={useChartHistory} disabled={rangeLoading} className="min-h-10 rounded-lg border border-border px-3 text-xs font-medium text-foreground disabled:opacity-45">
              Use chart data
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          {activeHistoricalData
            ? `${activeHistoricalData.fromDate} – ${activeHistoricalData.toDate} · ${candles.length.toLocaleString()} candles loaded`
            : `${candles.length.toLocaleString()} candles currently loaded in the chart`}
        </p>
      </section>

      {candles.length < minBars ? (
        <section role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
          <h3 className="font-semibold text-foreground">Not enough historical candles</h3>
          <p className="mt-1 text-xs text-muted-foreground">This chart currently provides {candles.length} bars. The selected strategy needs at least {minBars}. Load more chart history, then run the test again.</p>
        </section>
      ) : (
        <section className="rounded-xl border border-border bg-card p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-foreground">Execution settings</h3>
              <p className="text-[11px] text-muted-foreground">Essential controls first. Advanced execution and validation options are collapsed by default.</p>
            </div>
            <span className="shrink-0 rounded-md bg-secondary px-2 py-1 text-[10px] text-muted-foreground">Market simulation</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            <label className={labelClass}>Position size (%)
              <input className={inputClass} type="number" min={1} max={100} value={positionSize} onChange={(event) => setPositionSize(Math.min(100, Math.max(1, Number(event.target.value) || 1)))} />
            </label>
            <label className={labelClass}>Fee (bps)
              <input className={inputClass} type="number" min={0} max={500} value={feeBps} onChange={(event) => setFeeBps(Math.min(500, Math.max(0, Number(event.target.value) || 0)))} />
            </label>
            <label className={labelClass}>Slippage (bps)
              <input className={inputClass} type="number" min={0} max={9999} value={slippageBps} onChange={(event) => setSlippageBps(Math.min(9999, Math.max(0, Number(event.target.value) || 0)))} />
            </label>
            <label className={labelClass}>Stop loss (%)
              <input className={inputClass} type="number" min={0} max={99} value={stopLossPct} onChange={(event) => setStopLossPct(Math.min(99, Math.max(0, Number(event.target.value) || 0)))} />
              <span className="mt-1 block text-[10px]">0 disables stop-loss</span>
            </label>
            <label className={labelClass}>Take profit (%)
              <input className={inputClass} type="number" min={0} max={99} value={takeProfitPct} onChange={(event) => setTakeProfitPct(Math.min(99, Math.max(0, Number(event.target.value) || 0)))} />
              <span className="mt-1 block text-[10px]">0 disables take-profit</span>
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <label className="flex min-h-10 items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={allowShort} onChange={(event) => setAllowShort(event.target.checked)} className="h-4 w-4 accent-primary" />
              Allow short trades
            </label>
            <button type="button" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((open) => !open)} className="min-h-10 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-secondary">
              {advancedOpen ? "Hide advanced settings" : "Advanced settings"}
            </button>
          </div>

          {advancedOpen && (
            <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg bg-secondary/40 p-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className={labelClass}>Entry order
                <select className={inputClass} value={entryOrderType} onChange={(event) => setEntryOrderType(event.target.value as "MARKET" | "LIMIT")}>
                  <option value="MARKET">Market</option>
                  <option value="LIMIT">Limit · one-bar IOC</option>
                </select>
              </label>
              <label className={labelClass}>Limit offset (bps)
                <input className={inputClass} type="number" min={0} max={9999} disabled={entryOrderType !== "LIMIT"} value={limitOffsetBps} onChange={(event) => setLimitOffsetBps(Math.min(9999, Math.max(0, Number(event.target.value) || 0)))} />
              </label>
              <label className={labelClass}>OOS warm-up bars
                <input className={inputClass} type="number" min={2} max={100000} value={trainBars} onChange={(event) => setTrainBars(Math.max(2, Math.floor(Number(event.target.value) || 2)))} />
              </label>
              <label className={labelClass}>OOS test bars
                <input className={inputClass} type="number" min={1} max={100000} value={testBars} onChange={(event) => setTestBars(Math.max(1, Math.floor(Number(event.target.value) || 1)))} />
              </label>
              <div className="sm:col-span-2 xl:col-span-4">
                <label className="flex min-h-10 items-center gap-2 text-xs text-foreground">
                  <input type="checkbox" checked={applyVolumeCap} onChange={(event) => setApplyVolumeCap(event.target.checked)} className="h-4 w-4 accent-primary" />
                  Enforce maximum volume participation
                </label>
                <p className="text-[10px] text-muted-foreground">Off by default. If enabled, entries are capped at the selected share of the execution candle’s reported volume. This avoids silently blocking every trade when a provider reports missing/zero volume.</p>
                {applyVolumeCap && (
                  <label className={labelClass + " mt-2 max-w-xs"}>Maximum volume participation (%)
                    <input className={inputClass} type="number" min={1} max={100} value={maxVolumeParticipationPct} onChange={(event) => setMaxVolumeParticipationPct(Math.min(100, Math.max(1, Number(event.target.value) || 1)))} />
                  </label>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {allVolumeMissing && (
        <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-foreground">
          Volume is zero or unavailable on every loaded candle. Volume participation is disabled by default. If you enable its cap, entries can be blocked; verify the selected data provider before interpreting results.
        </div>
      )}
      {candles.length > 0 && zeroVolumeBars > 0 && !allVolumeMissing && (
        <p className="text-[11px] text-muted-foreground">{zeroVolumeBars.toLocaleString()} candles have zero or unavailable volume. The volume cap is currently {applyVolumeCap ? "enabled" : "disabled"}.</p>
      )}

      {error && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">{error}</div>}
      {result && !currentResult && !error && <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-foreground">The chart data or execution settings changed. Run the backtest again; previous results are intentionally marked stale.</div>}

      <div className="flex min-w-0 gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1">
        {([
          ["overview", "Overview"],
          ["trades", "Trades"],
          ["validation", "Validation"],
        ] as const).map(([view, label]) => (
          <button key={view} type="button" onClick={() => setActiveView(view)} className={"min-h-10 shrink-0 rounded-md px-4 text-xs font-medium transition-colors " + (activeView === view ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground")}>
            {label}
          </button>
        ))}
      </div>

      {activeView === "overview" && (
        <div className="space-y-3">
          {!currentResult && (
            <section className="rounded-xl border border-dashed border-border bg-card/50 p-5 text-center">
              <h3 className="font-semibold text-foreground">No backtest results yet</h3>
              <p className="mx-auto mt-1 max-w-lg text-xs text-muted-foreground">Choose your execution settings and run the simulation. It will use the currently loaded {candles.length.toLocaleString()} candles for {symbol} ({timeframe}).</p>
              {candles.length >= minBars && <button type="button" onClick={run} disabled={busy !== null || !workerReady} className="mt-3 min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-45">{busy === "backtest" ? "Running…" : "Run backtest"}</button>}
            </section>
          )}
          {currentResult && (
            <>
              {currentResult.totalTrades === 0 && (
                <section role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
                  <h3 className="text-sm font-semibold text-foreground">No trades were generated</h3>
                  <p className="mt-1 text-xs text-muted-foreground">{applyVolumeCap && zeroVolumeBars > 0 ? "The volume cap is enabled and some execution bars have zero or unavailable volume. Disable the cap or choose a data source with volume before treating this as a strategy result." : "The candle-engulfing price-action rule did not produce an executable entry in this sample. Try loading more history or checking another symbol/timeframe. This is not an execution error."}</p>
                </section>
              )}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {metrics.map(([label, value]) => (
                  <div key={label} className="min-w-0 rounded-xl border border-border bg-card p-3">
                    <div className="text-[10px] text-muted-foreground">{label}</div>
                    <div className="mt-1 truncate font-mono text-base font-semibold text-foreground sm:text-lg">{value}</div>
                  </div>
                ))}
              </div>
              <section aria-label="Backtest equity curve" className="rounded-xl border border-border bg-card p-3 sm:p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">Equity curve</span>
                  <span className="font-mono text-xs text-muted-foreground">{currency(currentResult.initialCapital)} → {currency(currentResult.finalEquity)}</span>
                </div>
                <svg viewBox="0 0 1000 200" role="img" aria-label="Backtest equity over time" className="h-36 w-full overflow-visible text-primary sm:h-48">
                  <line x1="0" y1="178" x2="1000" y2="178" stroke="currentColor" strokeOpacity="0.18" strokeDasharray="4 6" />
                  <polyline points={equityPolyline(currentResult.equityCurve)} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </svg>
                <p className="mt-1 text-[10px] text-muted-foreground">OHLC-based estimate; not tick-level execution or a guarantee of live results.</p>
              </section>
            </>
          )}
        </div>
      )}

      {activeView === "trades" && (
        <section className="min-w-0 rounded-xl border border-border bg-card p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-semibold text-foreground">Trade ledger</h3>
            <span className="text-[11px] text-muted-foreground">{currentResult ? currentResult.totalTrades + " trades" : "Run a backtest first"}</span>
          </div>
          {!currentResult || currentResult.trades.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">No trades to display.</p>
          ) : (
            <>
              <div className="space-y-2 md:hidden">
                {currentResult.trades.slice().reverse().map((trade, index) => (
                  <article key={trade.entryTime + "-" + index} className="rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className={"text-xs font-semibold " + (trade.side === "LONG" ? "text-buy" : "text-sell")}>{trade.side}</span>
                      <span className={"font-mono text-sm font-semibold " + (trade.netPnl >= 0 ? "text-success" : "text-destructive")}>{currency(trade.netPnl)}</span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                      <div><span className="text-muted-foreground">Entry</span><div className="font-mono text-foreground">{trade.entryPrice.toFixed(4)}</div></div>
                      <div><span className="text-muted-foreground">Exit</span><div className="font-mono text-foreground">{trade.exitPrice.toFixed(4)}</div></div>
                      <div><span className="text-muted-foreground">Opened</span><div className="text-foreground">{formatCandleTime(trade.entryTime)}</div></div>
                      <div><span className="text-muted-foreground">Closed</span><div className="text-foreground">{formatCandleTime(trade.exitTime)}</div></div>
                      <div><span className="text-muted-foreground">Fees</span><div className="font-mono text-foreground">{currency(trade.fees)}</div></div>
                      <div><span className="text-muted-foreground">Exit reason</span><div className="text-foreground">{trade.exitReason.replaceAll("_", " ")}</div></div>
                    </div>
                  </article>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[760px] text-xs">
                  <thead className="text-left text-muted-foreground"><tr className="border-b border-border"><th className="py-2">Side</th><th>Entry time</th><th>Exit time</th><th>Entry</th><th>Exit</th><th>Fees</th><th>Net P&L</th><th>Reason</th></tr></thead>
                  <tbody>{currentResult.trades.slice().reverse().map((trade, index) => (
                    <tr key={trade.entryTime + "-" + index} className="border-b border-border/60">
                      <td className={"py-2 " + (trade.side === "LONG" ? "text-buy" : "text-sell")}>{trade.side}</td>
                      <td>{formatCandleTime(trade.entryTime)}</td><td>{formatCandleTime(trade.exitTime)}</td>
                      <td className="font-mono">{trade.entryPrice.toFixed(4)}</td><td className="font-mono">{trade.exitPrice.toFixed(4)}</td><td className="font-mono">{currency(trade.fees)}</td>
                      <td className={"font-mono " + (trade.netPnl >= 0 ? "text-success" : "text-destructive")}>{currency(trade.netPnl)}</td><td>{trade.exitReason.replaceAll("_", " ")}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {activeView === "validation" && (
        <div className="space-y-3">
          <section className="rounded-xl border border-border bg-card p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h3 className="font-semibold text-foreground">Out-of-sample validation</h3><p className="text-[11px] text-muted-foreground">Chronological folds · no parameter fitting or optimizer.</p></div>
              <button type="button" onClick={runWalkForwardEvaluation} disabled={busy !== null || !workerReady || candles.length <= trainBars} className="min-h-10 rounded-lg border border-border px-3 text-xs font-medium text-foreground disabled:opacity-40">{busy === "walk-forward" ? "Validating…" : "Run walk-forward"}</button>
            </div>
            {currentWalkForwardResult ? (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ["OOS net P&L", currency(currentWalkForwardResult.outOfSample.netProfit)],
                  ["OOS win rate", (currentWalkForwardResult.outOfSample.winRate * 100).toFixed(1) + "%"],
                  ["OOS profit factor", Number.isFinite(currentWalkForwardResult.outOfSample.netProfitFactor) ? currentWalkForwardResult.outOfSample.netProfitFactor.toFixed(2) : "∞"],
                  ["OOS trades", String(currentWalkForwardResult.outOfSample.totalTrades)],
                  ["Average fold return", (currentWalkForwardResult.outOfSample.averageFoldReturnPct * 100).toFixed(2) + "%"],
                  ["Worst fold drawdown", (currentWalkForwardResult.outOfSample.worstFoldDrawdown * 100).toFixed(2) + "%"],
                  ["Fees", currency(currentWalkForwardResult.outOfSample.totalFees)],
                  ["Folds", String(currentWalkForwardResult.outOfSample.foldCount)],
                ].map(([label, value]) => <div key={label} className="rounded-lg border border-border p-3"><div className="text-[10px] text-muted-foreground">{label}</div><div className="mt-1 font-mono font-semibold text-foreground">{value}</div></div>)}
              </div>
            ) : <p className="mt-3 text-xs text-muted-foreground">Set warm-up and test window sizes in Advanced settings, then run the evaluation. Current loaded bars: {candles.length}.</p>}
          </section>

          <section className="rounded-xl border border-border bg-card p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h3 className="font-semibold text-foreground">Monte Carlo · trade bootstrap</h3><p className="text-[11px] text-muted-foreground">1,000 reproducible trade-sequence simulations.</p></div>
              <button type="button" onClick={runMonteCarloEvaluation} disabled={busy !== null || !workerReady || !currentResult || currentResult.totalTrades === 0} className="min-h-10 rounded-lg border border-border px-3 text-xs font-medium text-foreground disabled:opacity-40">{busy === "monte-carlo" ? "Simulating…" : "Run Monte Carlo"}</button>
            </div>
            {currentMonteCarloResult ? (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ["Median ending equity", currency(currentMonteCarloResult.endingEquity.median)],
                  ["5th percentile", currency(currentMonteCarloResult.endingEquity.p5)],
                  ["95th percentile", currency(currentMonteCarloResult.endingEquity.p95)],
                  ["Mean ending equity", currency(currentMonteCarloResult.endingEquity.mean)],
                  ["Median max DD", (currentMonteCarloResult.maxDrawdownPct.median * 100).toFixed(2) + "%"],
                  ["95th pct max DD", (currentMonteCarloResult.maxDrawdownPct.p95 * 100).toFixed(2) + "%"],
                  ["Probability of loss", (currentMonteCarloResult.probabilityOfLossPct * 100).toFixed(1) + "%"],
                  ["Probability DD > 20%", (currentMonteCarloResult.probabilityOfDrawdownOver20Pct * 100).toFixed(1) + "%"],
                ].map(([label, value]) => <div key={label} className="rounded-lg border border-border p-3"><div className="text-[10px] text-muted-foreground">{label}</div><div className="mt-1 font-mono font-semibold text-foreground">{value}</div></div>)}
              </div>
            ) : <p className="mt-3 text-xs text-muted-foreground">Run a backtest with at least one closed trade first. Results are a close-to-close bootstrap, not a tick-level risk model.</p>}
          </section>

          {currentWalkForwardResult && (
            <section className="rounded-xl border border-border bg-card p-3 sm:p-4">
              <h3 className="mb-2 font-semibold text-foreground">Walk-forward folds</h3>
              <div className="space-y-2 md:hidden">
                {currentWalkForwardResult.folds.map((fold) => <article key={fold.index} className="rounded-lg border border-border p-3 text-xs"><div className="flex justify-between"><strong>Fold {fold.index}</strong><strong className="font-mono">{currency(fold.result.netProfit)}</strong></div><p className="mt-1 text-muted-foreground">{formatCandleTime(fold.testStartTime)} – {formatCandleTime(fold.testEndTime)}</p><p className="mt-1">Trades: {fold.result.totalTrades} · Max DD: {(fold.result.maxDrawdown * 100).toFixed(2)}%</p></article>)}
              </div>
              <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[540px] text-xs"><thead className="text-left text-muted-foreground"><tr className="border-b border-border"><th className="py-2">Fold</th><th>Test start</th><th>Test end</th><th>Trades</th><th>Net P&L</th><th>Max DD</th></tr></thead><tbody>{currentWalkForwardResult.folds.map((fold) => <tr key={fold.index} className="border-b border-border/60"><td className="py-2">{fold.index}</td><td>{formatCandleTime(fold.testStartTime)}</td><td>{formatCandleTime(fold.testEndTime)}</td><td>{fold.result.totalTrades}</td><td className="font-mono">{currency(fold.result.netProfit)}</td><td className="font-mono">{(fold.result.maxDrawdown * 100).toFixed(2)}%</td></tr>)}</tbody></table></div>
              <p className="mt-2 text-[10px] text-muted-foreground">The strategy remains fixed across folds. Warm-up bars supply history; they are not used for parameter training.</p>
            </section>
          )}
        </div>
      )}

      <footer className="border-t border-border pt-3 text-[10px] leading-relaxed text-muted-foreground">
        Backtests use {activeHistoricalData ? "the independently loaded historical date range" : "the currently loaded chart candles"} and a built-in candle-engulfing price-action rule. Market entries fill at the next candle open; fees and slippage are simulated. OHLC cannot reconstruct intrabar tick order. Limit orders are one-bar IOC. Pine Script execution, parameter optimization, funding, order-book depth and live execution are not included.
      </footer>
    </div>
  );
}
