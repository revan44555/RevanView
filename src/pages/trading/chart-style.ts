import { useEffect, useSyncExternalStore } from "react";
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  LineSeries,
  PriceScaleMode,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import { safeStorage } from "../../lib/safe-storage.ts";

export const CHART_TYPES = [
  { id: "candles", label: "Mum" },
  { id: "heikin", label: "Heikin Ashi" },
  { id: "bars", label: "Çubuk" },
  { id: "line", label: "Çizgi" },
  { id: "area", label: "Alan" },
  { id: "baseline", label: "Taban çizgisi" },
] as const;
export const SCALE_MODES = [
  { id: "normal", label: "Normal", mode: PriceScaleMode.Normal },
  { id: "log", label: "Logaritmik", mode: PriceScaleMode.Logarithmic },
  { id: "percent", label: "Yüzde", mode: PriceScaleMode.Percentage },
] as const;
export type ChartType = (typeof CHART_TYPES)[number]["id"];
export type ScaleMode = (typeof SCALE_MODES)[number]["id"];

const KEY = "rv-chart-style";
const listeners = new Set<() => void>();
let current: { type: ChartType; scale: ScaleMode } | null = null;

function read() {
  if (current) return current;
  const [type, scale] = (safeStorage.getItem(KEY) ?? "").split(":");
  current = {
    type: CHART_TYPES.find((t) => t.id === type)?.id ?? "candles",
    scale: SCALE_MODES.find((s) => s.id === scale)?.id ?? "normal",
  };
  return current;
}

export function setChartStyle(change: Partial<{ type: ChartType; scale: ScaleMode }>) {
  current = { ...read(), ...change };
  safeStorage.setItem(KEY, `${current.type}:${current.scale}`);
  for (const listener of listeners) listener();
}

export function useChartStyle() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, read);
}

export function heikinAshi(bars: readonly CandlestickData<Time>[]): CandlestickData<Time>[] {
  const out: CandlestickData<Time>[] = [];
  for (const bar of bars) {
    const prev = out[out.length - 1];
    const close = (bar.open + bar.high + bar.low + bar.close) / 4;
    const open = prev ? (prev.open + prev.close) / 2 : (bar.open + bar.close) / 2;
    out.push({ time: bar.time, open, close, high: Math.max(bar.high, open, close), low: Math.min(bar.low, open, close) });
  }
  return out;
}

const HIDDEN = "rgba(0,0,0,0)";

/**
 * Draws the chosen chart type on top of the candle series. The candle series
 * stays (invisible) because drawings, price lines and the legend hang off it.
 */
export function useChartStyleSeries(
  chartRef: React.RefObject<IChartApi | null>,
  candleRef: React.RefObject<ISeriesApi<"Candlestick"> | null>,
  chartEpoch: number,
  colors: { up: string; down: string },
  prefs: { showWicks: boolean; showCandleBorders: boolean },
) {
  const { type, scale } = useChartStyle();

  useEffect(() => {
    chartRef.current?.priceScale("right").applyOptions({ mode: SCALE_MODES.find((s) => s.id === scale)!.mode });
  }, [chartRef, chartEpoch, scale]);

  useEffect(() => {
    const chart = chartRef.current;
    const candles = candleRef.current;
    if (!chart || !candles || type === "candles") return;
    const { up, down } = colors;
    const quiet = { priceLineVisible: false, lastValueVisible: false, priceFormat: candles.options().priceFormat };
    const series: ISeriesApi<SeriesType> =
      type === "heikin"
        ? chart.addSeries(CandlestickSeries, { ...quiet, upColor: up, downColor: down, borderVisible: false, wickUpColor: up, wickDownColor: down })
        : type === "bars"
          ? chart.addSeries(BarSeries, { ...quiet, upColor: up, downColor: down })
          : type === "line"
            ? chart.addSeries(LineSeries, { ...quiet, color: "#E08A3C", lineWidth: 2 })
            : type === "area"
              ? chart.addSeries(AreaSeries, { ...quiet, lineColor: "#E08A3C", topColor: "#E08A3C55", bottomColor: "#E08A3C05", lineWidth: 2 })
              : chart.addSeries(BaselineSeries, { ...quiet, topLineColor: up, bottomLineColor: down });

    candles.applyOptions({ upColor: HIDDEN, downColor: HIDDEN, borderVisible: false, wickVisible: false });
    const sync = () => {
      const bars = candles.data() as CandlestickData<Time>[];
      if (type === "heikin") series.setData(heikinAshi(bars));
      else if (type === "bars") series.setData(bars);
      else series.setData(bars.map((b) => ({ time: b.time, value: b.close })));
      const mid = bars[Math.floor(bars.length / 2)];
      if (type === "baseline" && mid) series.applyOptions({ baseValue: { type: "price", price: mid.close } });
    };
    sync();
    candles.subscribeDataChanged(sync);
    return () => {
      try {
        candles.unsubscribeDataChanged(sync);
        chart.removeSeries(series);
        candles.applyOptions({ upColor: up, downColor: down, borderVisible: prefs.showCandleBorders, wickVisible: prefs.showWicks });
      } catch {
        /* the chart is already gone */
      }
    };
  }, [chartRef, candleRef, chartEpoch, type, colors.up, colors.down, prefs.showCandleBorders, prefs.showWicks]); // eslint-disable-line react-hooks/exhaustive-deps
}
