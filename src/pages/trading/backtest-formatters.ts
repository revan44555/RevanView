import type { BacktestResult } from "../../services/backtest/index.ts";

export const currency = (value: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);

export function formatCandleTime(value: number): string {
  const milliseconds = Math.abs(value) >= 1_000_000_000_000 ? value : value * 1000;
  return new Date(milliseconds).toLocaleString();
}

export function equityPolyline(points: BacktestResult["equityCurve"]): string {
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
