import { SymbolIcon } from "./SymbolIcon.tsx";
import { useEffect, useMemo, useState } from "react";
import { useTerminal } from "../../terminal/use-terminal.ts";
import { INDICATOR_REGISTRY } from "../../lib/indicators.ts";
import { TIMEFRAMES } from "../../pages/trading/constants.ts";
import { cn } from "../../lib/utils.ts";

/** AXIN CommandPalette (⌘K): symbol jump, timeframe, indicators, cleanup commands. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { symbols, selectedSymbol, setSelectedSymbol, timeframe, setTimeframe, activeIndicators, toggleIndicator, clearIndicators, clearDrawings } = useTerminal();
  const [q, setQ] = useState("");
  const close = () => { setQ(""); onClose(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && open) { setQ(""); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const filtered = useMemo(() => symbols.filter((s) => s.name.toLowerCase().includes(q.toLowerCase())), [symbols, q]);
  if (!open) return null;
  const run = (fn: () => void) => { fn(); close(); };
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-black/50 pt-[12vh]" onClick={close}>
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sembol ara veya komut…"
          className="w-full border-b border-border bg-transparent px-4 py-3 text-sm outline-none" />
        <div className="max-h-[50vh] overflow-y-auto p-2">
          <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-muted-foreground">Semboller</div>
          {filtered.map((s) => (
            <button key={s.name} onClick={() => run(() => setSelectedSymbol(s.name))}
              className={cn("flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary", s.name === selectedSymbol && "text-copper")}>
              <span className="flex items-center gap-2 font-medium"><SymbolIcon symbol={s.name} />{s.name}</span><span className="text-xs text-muted-foreground">{s.displayName ?? ""}</span>
            </button>
          ))}
          <div className="mt-2 px-2 py-1 text-[10px] uppercase tracking-wider text-muted-foreground">Zaman dilimi</div>
          <div className="flex flex-wrap gap-1 px-2">
            {TIMEFRAMES.map((tf) => (
              <button key={tf} onClick={() => run(() => setTimeframe(tf))}
                className={cn("rounded-full border border-border px-3 py-1 text-xs", tf === timeframe ? "border-copper/40 bg-copper/15 text-copper" : "hover:bg-secondary")}>{tf}</button>
            ))}
          </div>
          <div className="mt-2 px-2 py-1 text-[10px] uppercase tracking-wider text-muted-foreground">İndikatörler</div>
          {INDICATOR_REGISTRY.map((ind) => (
            <button key={ind.type} onClick={() => toggleIndicator(ind.type)}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary">
              <span>{ind.label}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[10px]", activeIndicators.includes(ind.type) ? "bg-copper/15 text-copper" : "bg-secondary text-muted-foreground")}>
                {activeIndicators.includes(ind.type) ? "Ekli" : "Ekle"}
              </span>
            </button>
          ))}
          <div className="mt-2 px-2 py-1 text-[10px] uppercase tracking-wider text-muted-foreground">Komutlar</div>
          <button onClick={() => run(clearIndicators)} className="flex w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary">İndikatörleri temizle</button>
          <button onClick={() => run(clearDrawings)} className="flex w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-secondary">Çizimleri temizle</button>
        </div>
      </div>
    </div>
  );
}
