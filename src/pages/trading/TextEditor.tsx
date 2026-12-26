import { useEffect, useRef, useState } from "react";
import { Check, Minus, Plus, Settings2, Trash2 } from "lucide-react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import { makeResolveCtx, resolveEntry } from "../../lib/chart-plugins/drawing-tools/resolve.ts";
import { intervalMs } from "../../adapter/intervals.ts";
import { DRAWING_COLORS, type DrawingLine } from "./constants.ts";

const button = "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg active:bg-secondary";

/**
 * Typing straight onto the chart, as on TradingView. The box sits where the
 * text will be, but never so low that the phone keyboard would cover it.
 */
export function TextEditor({ chart, series, drawing, timeframe, onSave, onRemove, onSettings, onClose }: {
  chart: IChartApi;
  series: ISeriesApi<"Candlestick">;
  drawing: DrawingLine;
  timeframe: string;
  onSave: (d: DrawingLine) => void;
  onRemove: () => void;
  onSettings: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(drawing.text ?? "");
  const [color, setColor] = useState(drawing.color);
  const [size, setSize] = useState(drawing.fontSize ?? 14);
  const [anchor] = useState(() => {
    const e = resolveEntry(drawing, makeResolveCtx(chart, series, intervalMs(timeframe) / 1000), "normal");
    const width = chart.timeScale().width();
    const height = chart.paneSize().height;
    return {
      left: Math.max(4, Math.min((e.x1 ?? width / 2) - 6, width - 200)),
      top: Math.max(52, Math.min((e.y1 ?? height / 3) - 6, height * 0.35)),
    };
  });
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, []);

  const done = () => {
    if (!text.trim()) onRemove();
    else onSave({ ...drawing, text, color, fontSize: size });
    onClose();
  };
  const lines = text.split("\n");
  const longest = lines.reduce((m, l) => Math.max(m, l.length), 10);

  return (
    <div lang="tr" className="absolute inset-0 z-[36]">
      <button type="button" aria-label="Yazıyı bitir" className="absolute inset-0 cursor-default" onClick={done} />
      <div role="toolbar" aria-label="Yazı" className="absolute left-1 right-1 top-1 mx-auto flex max-w-md items-center gap-0.5 overflow-x-auto rounded-xl border border-border bg-card p-0.5 shadow-lg no-scrollbar">
        {DRAWING_COLORS.slice(0, 5).map((c) => (
          <button key={c} type="button" aria-label={`Renk ${c}`} aria-pressed={color === c} onClick={() => { setColor(c); box.current?.focus(); }} className={button}>
            <span className={`h-5 w-5 rounded-full border border-border ${color === c ? "ring-2 ring-primary" : ""}`} style={{ backgroundColor: c }} />
          </button>
        ))}
        <button type="button" aria-label="Küçült" onClick={() => setSize((s) => Math.max(10, s - 2))} className={button}><Minus className="h-4 w-4" /></button>
        <span className="w-6 shrink-0 text-center font-mono text-xs">{size}</span>
        <button type="button" aria-label="Büyüt" onClick={() => setSize((s) => Math.min(40, s + 2))} className={button}><Plus className="h-4 w-4" /></button>
        <button type="button" aria-label="Diğer ayarlar" onClick={() => { done(); onSettings(); }} className={button}><Settings2 className="h-4 w-4" /></button>
        <button type="button" aria-label="Sil" onClick={() => { onRemove(); onClose(); }} className={`${button} text-sell`}><Trash2 className="h-4 w-4" /></button>
        <button type="button" aria-label="Tamam" onClick={done} className={`${button} ml-auto text-primary`}><Check className="h-5 w-5" /></button>
      </div>
      <textarea
        ref={box}
        aria-label="Yazı metni"
        placeholder="Metin ekle"
        value={text}
        rows={lines.length}
        cols={longest + 1}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") done();
        }}
        className="absolute resize-none overflow-hidden rounded-md border-2 border-primary bg-card/95 px-1.5 py-1 leading-tight outline-none"
        style={{ left: anchor.left, top: anchor.top, color, fontSize: Math.max(16, size), maxWidth: `calc(100% - ${anchor.left + 4}px)` }}
      />
    </div>
  );
}
