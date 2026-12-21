import { useEffect, useState } from "react";
import { Command, Moon, Search, Sun } from "lucide-react";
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
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3 md:gap-3 md:px-4">
      <div className="flex items-center gap-2 font-semibold tracking-tight">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 17C7 17 7 7 11 7s4 10 8 10" stroke="hsl(var(--copper))" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        <span className="text-sm">RevanView</span>
      </div>
      <button type="button" onClick={onOpenPalette} aria-label="Ara veya komut ver"
        className="ml-auto flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground md:hidden">
        <Search className="h-4 w-4" />
      </button>
      <button type="button" onClick={onOpenPalette}
        className="mx-auto hidden w-full max-w-md flex-1 items-center gap-2 md:flex rounded-full border border-border bg-background px-4 py-1.5 text-xs text-muted-foreground transition-colors hover:border-copper/50">
        <Command className="h-3 w-3" /> Ara veya komut ver…
        <kbd className="ml-auto rounded border border-border px-1.5 font-mono text-[10px]">⌘K</kbd>
      </button>
      <div className="text-right leading-tight md:ml-auto">
        <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Özkaynak</div>
        <div className="font-mono text-sm font-medium tabular-nums">
          {formatCurrency(equity)}{" "}
          <span className={cn("hidden text-[11px] sm:inline", up ? "text-buy" : "text-sell")}>{up ? "▲" : "▼"} {formatCurrency(Math.abs(positionPnl))}</span>
        </div>
      </div>
      <span className={cn("h-2 w-2 rounded-full", isFeedConnected ? "axin-pulse bg-buy" : "bg-sell")} title={isFeedConnected ? "Canlı" : "Bağlantı yok"} />
      <button type="button" onClick={toggleTheme} aria-label="Tema değiştir"
        className="flex h-11 w-11 items-center justify-center rounded-full border border-border text-muted-foreground md:h-8 md:w-8 transition-colors hover:bg-secondary hover:text-foreground">
        {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      </button>
    </header>
  );
}
