import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";

/**
 * Choosing the starting bar with a finger, as on TradingView: a tap or drag
 * only moves the line, and the button confirms, so a slip costs nothing.
 */
export function ReplayPicker({ chart, series, onPick }: {
  chart: IChartApi;
  series: ISeriesApi<"Candlestick">;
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
  return (
    <>
      <div
        data-replay-picker=""
        className="absolute left-0 top-0 z-[35] touch-none overflow-hidden"
        style={{ width: scale.width(), bottom: scale.height() }}
        onPointerDown={(e) => {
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
          if (!d || d.moved) return;
          const logical = scale.coordinateToLogical(e.clientX - e.currentTarget.getBoundingClientRect().left);
          if (logical !== null) move(logical);
        }}
      >
        {x !== null && (
          <>
            <div className="absolute inset-y-0 right-0 bg-background/55" style={{ left: x + scale.options().barSpacing / 2 }} />
            <div className="absolute inset-y-0 border-l border-dashed border-primary" style={{ left: x }} />
          </>
        )}
      </div>
      <div lang="tr" className="absolute inset-x-2 z-40 mx-auto flex max-w-sm items-center gap-1 rounded-xl border border-border bg-card p-1 shadow-lg" style={{ bottom: scale.height() + 8 }}>
        <button type="button" aria-label="Bir mum geri" onClick={() => move(index - 1)} className="flex h-10 w-10 items-center justify-center rounded-lg active:bg-secondary"><ChevronLeft className="h-5 w-5" /></button>
        <span className="min-w-0 flex-1 text-center font-mono text-xs">
          {time != null && new Date(time * 1000).toLocaleString("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
        </span>
        <button type="button" aria-label="Bir mum ileri" onClick={() => move(index + 1)} className="flex h-10 w-10 items-center justify-center rounded-lg active:bg-secondary"><ChevronRight className="h-5 w-5" /></button>
        <button type="button" disabled={time == null} onClick={() => onPick((bar!.time as Time) as number)} className="flex h-10 items-center gap-1 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground"><Play className="h-4 w-4" /> Başlat</button>
      </div>
    </>
  );
}
