import type { CandlestickData, ISeriesApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, Time } from "lightweight-charts";
import { nextBarTime } from "../../adapter/intervals.ts";
import { formatCountdown } from "./utils.ts";

const FONT = "'JetBrains Mono', 'SF Mono', Menlo, monospace";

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
  // Drawn over the price axis: one rounded tag, the price with the time under it.
  const tag: IPrimitivePaneRenderer = {
    draw: (target) => {
      const { bar, timeframe, up, down, showCountdown } = read();
      const y = bar ? series.priceToCoordinate(bar.close) : null;
      if (!bar || y === null) return;
      target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
        const price = series.priceFormatter().format(bar.close);
        const left = showCountdown ? barCountdown(bar.time as number, timeframe) : "";
        const width = mediaSize.width - 3;
        const height = left ? 30 : 18;
        const top = y - 9;
        ctx.save();
        ctx.fillStyle = bar.close < bar.open ? down : up;
        ctx.beginPath();
        ctx.roundRect(1, top, width, height, 5);
        ctx.fill();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#0b0b0b";
        ctx.font = `700 11px ${FONT}`;
        ctx.fillText(price, 1 + width / 2, top + 9.5, width - 4);
        if (left) {
          ctx.globalAlpha = 0.75;
          ctx.font = `500 9.5px ${FONT}`;
          ctx.fillText(left, 1 + width / 2, top + 22, width - 4);
        }
        ctx.restore();
      });
    },
  };
  const views: IPrimitivePaneView[] = [{ zOrder: () => "top", renderer: () => tag }];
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
    priceAxisPaneViews: () => views,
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
