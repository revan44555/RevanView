import { useEffect, useState } from "react";
import { Command, Moon, Sun } from "lucide-react";
import { useTerminal } from "../../terminal/use-terminal.ts";
import { formatCurrency, cn } from "../../lib/utils.ts";

/** AXIN StatusStrip: brand + command trigger + account verdict + pulse + theme. */
export function StatusStrip({ onOpenPalette }: { onOpenPalette: () => void }) {
  const { account, positionPnl, isFeedConnected, isDark } = useTerminal();
  const [, force] = useState(0);
  useEffect(() => {
    try { if (localStorage.getItem("rv_theme") === "light") document.documentElement.classList.add("light"); } catch { /* ignore */ }
  }, []);
  const toggleTheme = () => {
    const makeLight = !document.documentElement.classList.contains("light");
    document.documentElement.classList.toggle("light", makeLight);
    try { localStorage.setItem("rv_theme", makeLight ? "light" : "dark"); } catch { /* ignore */ }
    force((n) => n + 1);
  };
  const equity = account?.equity ?? account?.balance ?? 0;
  const up = positionPnl >= 0;
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-card px-4">
      <div className="flex items-center gap-2 font-semibold tracking-tight">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 17C7 17 7 7 11 7s4 10 8 10" stroke="hsl(var(--copper))" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        <span className="text-sm">RevanView</span>
      </div>
      <button type="button" onClick={onOpenPalette}
        className="mx-auto flex w-full max-w-md flex-1 items-center gap-2 rounded-full border border-border bg-background px-4 py-1.5 text-xs text-muted-foreground transition-colors hover:border-copper/50">
        <Command className="h-3 w-3" /> Ara veya komut ver…
        <kbd className="ml-auto rounded border border-border px-1.5 font-mono text-[10px]">⌘K</kbd>
      </button>
      <div className="ml-auto text-right leading-tight">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Özkaynak</div>
        <div className="font-mono text-sm font-medium tabular-nums">
          {formatCurrency(equity)}{" "}
          <span className={cn("text-[11px]", up ? "text-buy" : "text-sell")}>{up ? "▲" : "▼"} {formatCurrency(Math.abs(positionPnl))}</span>
        </div>
      </div>
      <span className={cn("h-2 w-2 rounded-full", isFeedConnected ? "axin-pulse bg-buy" : "bg-sell")} title={isFeedConnected ? "Canlı" : "Bağlantı yok"} />
      <button type="button" onClick={toggleTheme} aria-label="Tema değiştir"
        className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
        {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      </button>
    </header>
  );
}
