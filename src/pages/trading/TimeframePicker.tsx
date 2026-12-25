import { useState } from "react";
import { Plus, X } from "lucide-react";
import { getAdapter, hasAdapter } from "../../adapter/index.ts";
import { intervalMs } from "../../adapter/intervals.ts";
import { Sheet } from "../../components/axin/Sheet.tsx";
import { safeStorage } from "../../lib/safe-storage.ts";
import { cn } from "../../lib/utils.ts";
import type { Timeframe } from "./constants.ts";

// Rows of five, as on TradingView: minutes, then hours up to a day, then longer.
const GROUPS: Array<{ label: string; items: Array<[value: string, text?: string]> }> = [
  { label: "Dakika", items: [["1m"], ["2m"], ["3m"], ["4m"], ["5m"], ["10m"], ["15m"], ["30m"], ["45m"]] },
  { label: "Saat", items: [["1h"], ["2h"], ["3h"], ["4h"], ["6h"], ["8h"], ["12h"], ["1d", "24h"]] },
  { label: "Gün · Hafta · Ay", items: [["1d"], ["3d"], ["1w"], ["1M"]] },
];
const KEY = "rv-custom-timeframes";

function readCustom(): string[] {
  try {
    const saved = JSON.parse(safeStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(saved) ? saved.filter((v): v is string => /^\d{1,3}[mh]$/.test(String(v))) : [];
  } catch {
    return [];
  }
}

const chip = "h-10 w-full rounded-lg border text-sm font-semibold tabular-nums";

/** The button showing the timeframe, and the panel that changes it. */
export function TimeframePicker({ value, onChange, className, disabled, children }: {
  value: Timeframe;
  onChange: (tf: Timeframe) => void;
  className?: string;
  disabled?: boolean;
  /** What the button shows; the timeframe itself by default. */
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(readCustom);
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<"m" | "h">("m");
  // A source that lists its timeframes serves those and nothing else.
  const supported = hasAdapter() ? getAdapter().marketData.timeframes : undefined;
  const has = (tf: string) => !supported || supported.includes(tf);

  const keep = (next: string[]) => {
    setCustom(next);
    safeStorage.setItem(KEY, JSON.stringify(next));
  };
  const pick = (tf: string) => {
    onChange(tf);
    setOpen(false);
  };
  const count = Number(amount);
  const valid = Number.isInteger(count) && count >= 1 && count <= (unit === "m" ? 720 : 23);

  const button = (tf: string, text = tf) => (
    <button
      key={text}
      type="button"
      aria-pressed={tf === value}
      onClick={() => pick(tf)}
      className={cn(chip, tf === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-secondary/60")}
    >
      {text}
    </button>
  );

  return (
    <>
      <button type="button" aria-label="Zaman dilimi" aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(true)} className={className}>
        {children ?? value}
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)}>
          <div
            role="dialog"
            aria-label="Zaman dilimi"
            lang="tr"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl border border-border bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-foreground md:w-96 md:rounded-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Zaman dilimi</h2>
              <button type="button" aria-label="Kapat" onClick={() => setOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-lg"><X className="h-5 w-5" /></button>
            </div>
            {GROUPS.map((group) => (
              <section key={group.label}>
                <h3 className="pb-1.5 pt-2 text-[11px] uppercase text-muted-foreground">{group.label}</h3>
                <div className="grid grid-cols-5 gap-1.5">{group.items.filter(([tf]) => has(tf)).map(([tf, text]) => button(tf, text))}</div>
              </section>
            ))}
            {!supported && (
              <section>
                <h3 className="pb-1.5 pt-3 text-[11px] uppercase text-muted-foreground">Özel süre</h3>
                {custom.length > 0 && (
                  <div className="mb-2 grid grid-cols-5 gap-1.5">
                    {custom.map((tf) => (
                      <span key={tf} className="relative">
                        {button(tf)}
                        <button type="button" aria-label={`${tf} süresini sil`} onClick={() => keep(custom.filter((c) => c !== tf))} className="absolute -right-1 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground"><X className="h-3 w-3" /></button>
                      </span>
                    ))}
                  </div>
                )}
                <form
                  className="flex gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!valid) return;
                    const tf = `${count}${unit}`;
                    if (!custom.includes(tf)) keep([...custom, tf].sort((a, b) => intervalMs(a) - intervalMs(b)));
                    setAmount("");
                    pick(tf);
                  }}
                >
                  <input aria-label="Süre" inputMode="numeric" placeholder="Örn. 7" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 3))} className="h-10 min-w-0 flex-1 text-sm" />
                  <select aria-label="Birim" value={unit} onChange={(e) => setUnit(e.target.value as "m" | "h")} className="h-10 text-sm">
                    <option value="m">dakika</option>
                    <option value="h">saat</option>
                  </select>
                  <button type="submit" disabled={!valid} className="flex h-10 items-center gap-1 rounded-lg bg-foreground px-3 text-sm font-semibold text-background disabled:opacity-40"><Plus className="h-4 w-4" /> Ekle</button>
                </form>
              </section>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
