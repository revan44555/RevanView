import type { CandlestickData, ISeriesApi, ISeriesPrimitive, ISeriesPrimitiveAxisView, Time } from "lightweight-charts";
import { nextBarTime } from "../../adapter/intervals.ts";
import { formatCountdown } from "./utils.ts";

export interface LastPriceState {
  bar: CandlestickData<Time> | null;
  timeframe: string;
  up: string;
  down: string;
  showCountdown: boolean;
}

/** Time left in the bar that opened at `openSec`, as the exchange opened it. */
export function barCountdown(openSec: number, timeframe: string, now = Date.now()): string {
  let close = nextBarTime(openSec * 1000, timeframe);
  while (close <= now) close = nextBarTime(close, timeframe);
  return formatCountdown(Math.ceil((close - now) / 1000));
}

/**
 * The one price on the chart, as on TradingView: the last trade on the price
 * axis, the time left in its bar underneath, and a dotted line across. It is
 * read from the candle itself, so the two can never disagree.
 */
export function attachLastPrice(series: ISeriesApi<"Candlestick">, read: () => LastPriceState) {
  let redraw = () => {};
  let lineColor = "";
  const view = (below: boolean): ISeriesPrimitiveAxisView => {
    const color = () => {
      const { bar, up, down } = read();
      return bar && bar.close < bar.open ? down : up;
    };
    const y = () => {
      const { bar } = read();
      return bar ? series.priceToCoordinate(bar.close) : null;
    };
    return {
      coordinate: () => (y() ?? -100) + (below ? 1 : 0),
      text: () => {
        const { bar, timeframe } = read();
        if (!bar) return "";
        return below ? barCountdown(bar.time as number, timeframe) : series.priceFormatter().format(bar.close);
      },
      textColor: () => "#ffffff",
      backColor: color,
      visible: () => y() !== null && (!below || read().showCountdown),
      tickVisible: () => !below,
    };
  };
  const views = [view(false), view(true)];
  const primitive: ISeriesPrimitive<Time> = {
    attached: ({ requestUpdate }) => {
      redraw = requestUpdate;
    },
    updateAllViews: () => {
      const { bar, up, down } = read();
      const color = bar && bar.close < bar.open ? down : up;
      if (color === lineColor) return;
      lineColor = color;
      // Outside the paint that asked for it.
      queueMicrotask(() => series.applyOptions({ priceLineColor: color }));
    },
    priceAxisViews: () => views,
  };
  series.attachPrimitive(primitive);
  const timer = setInterval(() => redraw(), 1000);
  return () => {
    clearInterval(timer);
    try {
      series.detachPrimitive(primitive);
    } catch {
      /* the chart is already gone */
    }
  };
}
