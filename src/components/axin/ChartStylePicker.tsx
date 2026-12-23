import { CHART_TYPES, SCALE_MODES, setChartStyle, useChartStyle, type ChartType, type ScaleMode } from "../../pages/trading/chart-style.ts";
import { cn } from "../../lib/utils.ts";

/** Chart type and price scale, as two rows of buttons. */
export function ChartStylePicker() {
  const { type, scale } = useChartStyle();
  const item = (on: boolean) => cn("min-h-12 rounded-xl px-2 text-sm font-medium", on ? "bg-primary text-primary-foreground" : "bg-secondary");
  return (
    <div lang="tr" className="space-y-4 p-3">
      <div className="grid grid-cols-2 gap-2">
        {CHART_TYPES.map((t) => (
          <button key={t.id} type="button" aria-pressed={type === t.id} onClick={() => setChartStyle({ type: t.id as ChartType })} className={item(type === t.id)}>{t.label}</button>
        ))}
      </div>
      <h3 className="text-xs font-semibold uppercase text-muted-foreground">Fiyat ölçeği</h3>
      <div className="grid grid-cols-3 gap-2">
        {SCALE_MODES.map((s) => (
          <button key={s.id} type="button" aria-pressed={scale === s.id} onClick={() => setChartStyle({ scale: s.id as ScaleMode })} className={item(scale === s.id)}>{s.label}</button>
        ))}
      </div>
    </div>
  );
}
