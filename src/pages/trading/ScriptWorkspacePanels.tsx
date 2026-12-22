import { useState } from "react";
import { safeStorage } from "../../lib/safe-storage.ts";
import { runSmaBacktest, type BacktestResult } from "../../services/backtest/index.ts";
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

function candleFingerprint(candles: Candle[]): string {
  // Two independent 32-bit rolling hashes cover every OHLCV field without
  // building a large serialized string for long chart histories.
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

function formatCandleTime(value: number): string {
  // Lightweight Charts timestamps are seconds; some providers supply ms.
  const milliseconds = Math.abs(value) >= 1_000_000_000_000 ? value : value * 1000;
  return new Date(milliseconds).toLocaleString();
}

export function StrategyTesterPanel({ candles, symbol, timeframe }: StrategyTesterPanelProps) {
  const [fastPeriod, setFastPeriod] = useState(9);
  const [slowPeriod, setSlowPeriod] = useState(21);
  const [positionSize, setPositionSize] = useState(10);
  const [feeBps, setFeeBps] = useState(5);
  const [slippageBps, setSlippageBps] = useState(2);
  const [stopLossPct, setStopLossPct] = useState(2);
  const [takeProfitPct, setTakeProfitPct] = useState(4);
  const [allowShort, setAllowShort] = useState(false);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [resultKey, setResultKey] = useState("");
  const [resultConfigKey, setResultConfigKey] = useState("");
  const [error, setError] = useState("");
  const dataKey = `${symbol}:${timeframe}:${candleFingerprint(candles)}`;
  const configKey = [fastPeriod, slowPeriod, positionSize, feeBps, slippageBps, stopLossPct, takeProfitPct, allowShort].join(":");
  const currentResult = resultKey === dataKey && resultConfigKey === configKey ? result : null;

  const run = () => {
    try {
      setError("");
      const nextResult = runSmaBacktest(candles, {
        initialCapital: 10_000,
        fastPeriod,
        slowPeriod,
        positionSize: positionSize / 100,
        feeRate: feeBps / 10_000,
        slippageBps,
        stopLossPct: stopLossPct > 0 ? stopLossPct / 100 : undefined,
        takeProfitPct: takeProfitPct > 0 ? takeProfitPct / 100 : undefined,
        allowShort,
      });
      setResult(nextResult);
      setResultKey(dataKey);
      setResultConfigKey(configKey);
    } catch (cause) {
      setResult(null);
      setError(cause instanceof Error ? cause.message : "Backtest could not be completed.");
    }
  };

  const metrics = currentResult ? [
    ["Net profit", currency(currentResult.netProfit)],
    ["Win rate", (currentResult.winRate * 100).toFixed(1) + "%"],
    ["Profit factor", Number.isFinite(currentResult.profitFactor) ? currentResult.profitFactor.toFixed(2) : "∞"],
    ["Max drawdown", (currentResult.maxDrawdown * 100).toFixed(2) + "%"],
    ["Trades", String(currentResult.totalTrades)],
    ["Final equity", currency(currentResult.finalEquity)],
  ] : [];

  return (
    <div className="flex h-full min-h-[180px] flex-col gap-3 overflow-auto p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-semibold">SMA crossover backtest</div>
          <div className="text-[10px] text-muted-foreground">{symbol} · {timeframe} · {candles.length} candles · next-bar-open fills</div>
        </div>
        <button onClick={run} disabled={candles.length === 0} className="rounded bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-40">
          Run backtest
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        {[
          { label: "Fast SMA", value: fastPeriod, set: setFastPeriod, min: 2, max: 500 },
          { label: "Slow SMA", value: slowPeriod, set: setSlowPeriod, min: 3, max: 1000 },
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
        <label className="flex items-end gap-2 text-[10px] text-muted-foreground">
          <input type="checkbox" checked={allowShort} onChange={(event) => setAllowShort(event.target.checked)} />
          Allow shorts
        </label>
      </div>

      {result && !currentResult && !error && <div className="text-[10px] text-muted-foreground">Chart data or backtest parameters changed. Run the backtest again to refresh these results.</div>}
      {error && <div role="alert" className="rounded border border-destructive/40 px-2 py-1.5 text-destructive">{error}</div>}
      {!currentResult && !error && <div className="text-[10px] text-muted-foreground">Set parameters and run the historical simulation. Initial capital: $10,000. Fees and slippage are applied to simulated fills.</div>}

      {currentResult && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {metrics.map(([label, value]) => (
              <div key={label} className="rounded border border-border px-2 py-1.5">
                <div className="text-[10px] text-muted-foreground">{label}</div>
                <div className="font-mono font-semibold">{value}</div>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[10px]">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border text-left">
                  <th className="py-1">Side</th><th>Entry</th><th>Exit</th><th>Entry price</th><th>Exit price</th><th>Net P&L</th><th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {currentResult.trades.slice(-20).reverse().map((trade, index) => (
                  <tr key={trade.entryTime + "-" + index} className="border-b border-border/50">
                    <td className={trade.side === "LONG" ? "py-1 text-buy" : "py-1 text-sell"}>{trade.side}</td>
                    <td>{formatCandleTime(trade.entryTime)}</td>
                    <td>{formatCandleTime(trade.exitTime)}</td>
                    <td className="font-mono">{trade.entryPrice.toFixed(4)}</td>
                    <td className="font-mono">{trade.exitPrice.toFixed(4)}</td>
                    <td className={trade.netPnl >= 0 ? "font-mono text-success" : "font-mono text-destructive"}>{currency(trade.netPnl)}</td>
                    <td>{trade.exitReason.replaceAll("_", " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[10px] text-muted-foreground">Showing the latest 20 of {currentResult.totalTrades} trades. SMA crossover only; no Pine Script execution, optimization, or tick-level fills.</div>
        </>
      )}
    </div>
  );
}

