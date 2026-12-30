import { useState } from "react";
import { Plus } from "lucide-react";
import { safeStorage } from "../../lib/safe-storage.ts";
import { cn } from "../../lib/utils.ts";

// The colour sheet of the phone's drawing bar: a palette, the colours picked by
// hand before, and how see-through the colour is.

const ROWS = [
  ["#FFFFFF", "#DBDBDB", "#B8B8B8", "#9C9C9C", "#808080", "#636363", "#464646", "#2E2E2E", "#141414", "#000000"],
  ["#F23645", "#FF9800", "#FFEB3B", "#4CAF50", "#089981", "#00BCD4", "#2962FF", "#673AB7", "#9C27B0", "#E91E63"],
  ["#FCCBCD", "#FFE0B2", "#FFF9C4", "#C8E6C9", "#ACE5DC", "#B2EBF2", "#BBD9FB", "#D1C4E9", "#E1BEE7", "#F8BBD0"],
  ["#F7777F", "#FFB74D", "#FFF176", "#81C784", "#42BDA8", "#4DD0E1", "#5B9CF6", "#9575CD", "#BA68C8", "#F06292"],
  ["#B22833", "#F57C00", "#FBC02D", "#388E3C", "#056656", "#0097A7", "#1848CC", "#512DA8", "#7B1FA2", "#C2185B"],
];

const KEY = "rv-drawing-colors";
const recent = (): string[] => (safeStorage.getItem(KEY) ?? "").split(",").filter((c) => /^#[0-9a-f]{6}$/i.test(c));

export function DrawingColorPanel({ label, color, opacity, onColor, onOpacity }: {
  label: string;
  /** #rrggbb */
  color: string;
  /** 0–1 */
  opacity: number;
  onColor: (color: string) => void;
  onOpacity: (opacity: number) => void;
}) {
  const [own, setOwn] = useState(recent);
  const keep = (next: string) => {
    const list = [next.toUpperCase(), ...own.filter((c) => c.toUpperCase() !== next.toUpperCase())].slice(0, 8);
    setOwn(list);
    safeStorage.setItem(KEY, list.join(","));
  };
  const swatch = (c: string) => (
    <button
      key={c}
      type="button"
      aria-label={`Renk ${c}`}
      aria-pressed={color.toUpperCase() === c.toUpperCase()}
      onClick={() => onColor(c)}
      className={cn("h-5 w-5 !min-h-0 !min-w-0 justify-self-center rounded-[7px] border shadow-sm", color.toUpperCase() === c.toUpperCase() ? "border-2 border-foreground" : "border-white/10")}
      style={{ background: c }}
    />
  );
  const percent = Math.round(opacity * 100);

  return (
    <div role="dialog" aria-label={label} className="mt-1.5 w-[min(16.5rem,calc(100vw-1rem))] rounded-2xl border border-border bg-card p-3 shadow-2xl">
      <div className="grid grid-cols-10 gap-y-1.5">{ROWS.flat().map(swatch)}</div>
      <div className="mt-2.5 grid grid-cols-10 gap-y-1.5 border-t border-border pt-2.5">
        {own.map(swatch)}
        <label className="relative flex h-5 w-5 items-center justify-center justify-self-center rounded-[7px] border border-border" aria-label="Özel renk">
          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
          <input type="color" value={color} onChange={(e) => { onColor(e.target.value); }} onBlur={(e) => keep(e.target.value)} className="absolute inset-0 h-full w-full opacity-0" />
        </label>
      </div>
      <span className="mt-2.5 block text-xs text-muted-foreground">Saydamlık</span>
      <div className="flex items-center gap-2.5">
        <input type="range" aria-label="Saydamlık" min={5} max={100} step={5} value={percent} onChange={(e) => onOpacity(Number(e.target.value) / 100)} className="h-9 min-w-0 flex-1" style={{ accentColor: color }} />
        <span className="w-12 rounded-md border border-border py-1 text-center text-xs tabular-nums">{percent}%</span>
      </div>
    </div>
  );
}
