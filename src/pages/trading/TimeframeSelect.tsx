import { getAdapter, hasAdapter } from "../../adapter/index.ts";
import { TIMEFRAMES, type Timeframe } from "./constants.ts";

const GROUPS = [
  { label: "Dakika", unit: "m" },
  { label: "Saat", unit: "h" },
  { label: "Gün / Hafta / Ay", unit: "dwM" },
];

/** Every timeframe the data source has, grouped as on TradingView. */
export function TimeframeSelect({ value, onChange, className, disabled }: {
  value: Timeframe;
  onChange: (tf: Timeframe) => void;
  className?: string;
  disabled?: boolean;
}) {
  const supported = hasAdapter() ? getAdapter().marketData.timeframes : undefined;
  const all = TIMEFRAMES.filter((tf) => !supported || supported.includes(tf));
  return (
    <select aria-label="Zaman dilimi" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as Timeframe)} className={className}>
      {GROUPS.map(({ label, unit }) => (
        <optgroup key={label} label={label}>
          {all.filter((tf) => unit.includes(tf.slice(-1))).map((tf) => <option key={tf} value={tf}>{tf}</option>)}
        </optgroup>
      ))}
    </select>
  );
}
