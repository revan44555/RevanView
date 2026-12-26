import { useEffect, useRef, useState } from "react";
import { ChevronsLeftRight } from "lucide-react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";

/**
 * Choosing the starting bar with a finger: dragging anywhere moves the line,
 * and one tap starts from the bar it stands on, wherever the tap lands, so the
 * finger never has to hit the candle itself.
 */
export function ReplayPicker({ chart, series, onAim, onPick }: {
  chart: IChartApi;
  series: ISeriesApi<"Candlestick">;
  onAim: (time: number) => void;
  onPick: (time: number) => void;
}) {
  const scale = chart.timeScale();
  const [index, setIndex] = useState(() => {
    const range = scale.getVisibleLogicalRange();
    const last = series.data().length - 1;
    return range ? Math.min(last, Math.max(0, Math.round((range.from + range.to) / 2))) : last;
  });
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const [, repaint] = useState(0);
  useEffect(() => {
    const redraw = () => repaint((n) => n + 1);
    scale.subscribeVisibleLogicalRangeChange(redraw);
    return () => scale.unsubscribeVisibleLogicalRangeChange(redraw);
  }, [scale]);

  const last = () => series.data().length - 1;
  const clamp = (i: number) => Math.min(last(), Math.max(0, Math.round(i)));
  /** Moves the line, bringing the chart along at its edges. */
  const move = (i: number) => {
    const next = clamp(i);
    const range = scale.getVisibleLogicalRange();
    if (range && (next < range.from + 2 || next > range.to - 2)) {
      const shift = next < range.from + 2 ? next - (range.from + 2) : next - (range.to - 2);
      scale.setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
    }
    setIndex(next);
  };

  const bar = series.dataByIndex(index);
  const x = scale.logicalToCoordinate(index as Parameters<typeof scale.logicalToCoordinate>[0]);
  const time = bar?.time as number | undefined;
  useEffect(() => {
    if (time !== undefined) onAim(time);
  });
  return (
      <div
        data-replay-picker=""
        className="absolute left-0 top-0 z-[35] touch-none overflow-hidden"
        style={{ width: scale.width(), bottom: scale.height() }}
        onPointerDown={(e) => {
          if (!e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, from: index, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || (!d.moved && Math.abs(e.clientX - d.x) < 8)) return;
          d.moved = true;
          move(d.from + (e.clientX - d.x) / scale.options().barSpacing);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (e.isPrimary && d && !d.moved && time !== undefined) onPick(time);
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        {x !== null && (
          <>
            <div className="absolute inset-y-0 right-0 bg-background/55" style={{ left: x + scale.options().barSpacing / 2 }} />
            <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary" style={{ left: x }} />
            <span className="absolute top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg" style={{ left: x }}>
              <ChevronsLeftRight className="h-4 w-4" />
            </span>
            {time != null && (
              <span className="absolute bottom-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-2 py-0.5 font-mono text-[11px] text-primary-foreground" style={{ left: Math.min(Math.max(x, 52), scale.width() - 52) }}>
                {new Date(time * 1000).toLocaleString("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
          </>
        )}
      </div>
  );
}
