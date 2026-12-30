import { cn } from "../../lib/utils.ts";

// Copied from the CC0 cryptocurrency-icons set. Coins without a file get a letter badge.
const FILES = import.meta.glob("./coins/*.svg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const ICONS = new Map(Object.entries(FILES).map(([path, url]) => [path.split("/").pop()!.replace(".svg", "").toUpperCase(), url]));

function baseAsset(symbol: string): string {
  return symbol.replace(/(\.S|_PERP)$/, "").replace(/[-/]?(USDT|USDC|USD)$/i, "").toUpperCase() || symbol.toUpperCase();
}

export function SymbolIcon({ symbol, className }: { symbol: string; className?: string }) {
  const base = baseAsset(symbol);
  const url = ICONS.get(base === "BTCDOM" ? "BTC" : base);
  if (url) return <img src={url} alt="" aria-hidden className={cn("h-5 w-5 shrink-0 rounded-full", className)} />;
  const hue = [...base].reduce((sum, ch) => sum + ch.charCodeAt(0) * 37, 0) % 360;
  return (
    <span aria-hidden style={{ background: `hsl(${hue} 55% 40%)` }} className={cn("inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white", className)}>
      {base[0]}
    </span>
  );
}
