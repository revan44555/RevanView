import { lazy, Suspense, useState, useCallback, useMemo } from "react";
import { Plus, Search, Star } from "lucide-react";
import { usePlaceOrder } from "../../services/queries.ts";
import { formatNumber, cn } from "../../lib/utils.ts";
import { WatchTrend } from "./WatchTrend.tsx";
import { SymbolIcon } from "../../components/axin/SymbolIcon.tsx";
import { getPipDigits } from "./utils.ts";
import { toast } from "../../services/toast.ts";
import { getAdapter } from "../../adapter/registry.ts";
import { AddPairs } from "./AddPairs.tsx";
import { MarketDominance } from "./MarketDominance.tsx";
import { safeStorage } from "../../lib/safe-storage.ts";
import { isHyperliquidMode } from "../../hyperliquid/ui/mode.ts";

// The Hyperliquid watchlist (categories, search, windowing, risk badges) is
// loaded on demand so it never reaches the default demo bundle.
const HlWatchlist = lazy(() =>
  import("../../hyperliquid/ui/HlWatchlist.tsx").then((m) => ({ default: m.HlWatchlist })),
);

export interface WatchlistPanelProps {
  symbols: Array<{
    id?: string;
    name: string;
    displayName?: string | null;
    assetClass?: string;
    category?: string;
    isActive?: boolean;
  }>;
  ticks: Record<string, { bid: number; ask: number; timestamp: number }>;
  selectedSymbol: string;
  onSelect: (s: string) => void;
  oneClick?: boolean;
  accountId?: string | null;
  isFeedConnected?: boolean;
}

/** The instrument list: the Hyperliquid variant when that adapter is installed, else the generic one. */
export function WatchlistPanel(props: WatchlistPanelProps) {
  if (isHyperliquidMode()) {
    return (
      <Suspense fallback={null}>
        <HlWatchlist {...props} />
      </Suspense>
    );
  }
  return <GenericWatchlistPanel {...props} />;
}

function GenericWatchlistPanel({
  symbols,
  ticks,
  selectedSymbol,
  onSelect,
  oneClick,
  accountId,
  isFeedConnected = true,
}: WatchlistPanelProps) {
  const [filter, setFilter] = useState("");
  const placeOrder = usePlaceOrder();

  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const saved = safeStorage.getItem("watchlist_favorites");
      return saved ? new Set(JSON.parse(saved)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });

  const toggleFavorite = useCallback((name: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      safeStorage.setItem("watchlist_favorites", JSON.stringify([...next]));
      return next;
    });
  }, []);

  // TradingView-style list: pairs taken off the list stay loaded, just not shown.
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try {
      return new Set<string>(JSON.parse(safeStorage.getItem("watchlist_hidden") ?? "[]"));
    } catch {
      return new Set<string>();
    }
  });
  const setShown = useCallback((name: string, show: boolean) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (show) next.delete(name);
      else next.add(name);
      safeStorage.setItem("watchlist_hidden", JSON.stringify([...next]));
      return next;
    });
  }, []);
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  const hasCatalog = Boolean(getAdapter().marketData.catalog);

  const categories = useMemo(() => {
    const cats = new Set(symbols.map((s) => s.category || "Other"));
    return Array.from(cats).sort();
  }, [symbols]);

  const [selectedCat, setSelectedCat] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return symbols
      .filter((s) => {
        if (hidden.has(s.name)) return false;
        if (filter && !`${s.name} ${s.displayName ?? ""}`.toLowerCase().includes(filter.toLowerCase())) return false;
        if (selectedCat === "★") return favorites.has(s.name);
        if (selectedCat && selectedCat !== "★" && s.category !== selectedCat) return false;
        return s.isActive !== false;
      })
      .sort((a, b) => {
        const aFav = favorites.has(a.name) ? 0 : 1;
        const bFav = favorites.has(b.name) ? 0 : 1;
        // The sort is stable: otherwise the feed's own order (most traded first) holds.
        return aFav - bFav;
      });
  }, [symbols, filter, selectedCat, favorites, hidden]);

  if (adding) {
    return (
      <AddPairs
        symbols={symbols}
        isShown={(name) => !hidden.has(name)}
        onToggle={setShown}
        onSelect={(name) => {
          setAdding(false);
          onSelect(name);
        }}
        onBack={() => setAdding(false)}
      />
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div lang="tr" className="border-b border-border bg-secondary pl-3 pr-1">
        <div className="flex items-center">
          <h3 className="flex-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {filtered.length} parite
          </h3>
          <button
            type="button"
            aria-label="Listede ara"
            aria-expanded={searching}
            onClick={() => {
              setSearching((v) => !v);
              setFilter("");
            }}
            className={cn("flex h-10 w-10 items-center justify-center rounded-lg hover:bg-background", searching && "text-primary")}
          >
            <Search className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Parite ekle" title="Parite ekle" onClick={() => setAdding(true)} className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-background">
            <Plus className="h-5 w-5" />
          </button>
        </div>
        {searching && (
          <input autoFocus aria-label="Listede ara" placeholder="Ara..." value={filter} onChange={(e) => setFilter(e.target.value)} className="mb-2 w-full pr-2 text-sm" />
        )}
      </div>
      {hasCatalog && <MarketDominance />}
      <div className="flex gap-1 px-2 py-1 border-b border-border overflow-x-auto text-[10px]">
        <button
          onClick={() => setSelectedCat(null)}
          className={cn(
            "px-2 py-0.5 rounded whitespace-nowrap",
            !selectedCat ? "bg-primary text-primary-foreground" : "hover:bg-secondary",
          )}
        >
          Tümü
        </button>
        <button
          onClick={() => setSelectedCat("★")}
          className={cn(
            "px-2 py-0.5 rounded whitespace-nowrap flex items-center gap-0.5",
            selectedCat === "★"
              ? "bg-primary text-primary-foreground"
              : "hover:bg-secondary text-yellow-400",
          )}
        >
          <Star className="h-2.5 w-2.5" fill="currentColor" />
          {favorites.size > 0 && <span className="text-[9px]">{favorites.size}</span>}
        </button>
        {categories.length > 1 && categories.map((c) => (
          <button
            key={c}
            onClick={() => setSelectedCat(c)}
            className={cn(
              "px-2 py-0.5 rounded whitespace-nowrap",
              selectedCat === c ? "bg-primary text-primary-foreground" : "hover:bg-secondary",
            )}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        {filtered.map((s) => {
          const t = ticks[s.name];
          const isFav = favorites.has(s.name);
          const handleQuickTrade = (side: "BUY" | "SELL") => {
            if (!isFeedConnected) {
              toast.warning("No Data Feed", "Cannot trade while disconnected");
              return;
            }
            if (!accountId) {
              toast.warning("No Account", "Select an account first");
              return;
            }
            placeOrder.mutate(
              {
                accountId,
                symbol: s.name,
                side,
                type: "MARKET",
                quantity: 0.1,
              },
              {
                onSuccess: () => toast.success("Quick Trade", `${side} 0.1 ${s.name}`),
                onError: (err: unknown) =>
                  toast.error("Trade Failed", (err as { message?: string })?.message || "Failed"),
              },
            );
          };
          return (
            <div
              key={s.id || s.name}
              className={cn(
                "w-full flex items-center justify-between px-3 py-1.5 text-xs hover:bg-secondary border-b border-border/30 group",
                s.name === selectedSymbol && "bg-secondary",
              )}
            >
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFavorite(s.name);
                }}
                className={cn(
                  "flex h-9 w-7 shrink-0 -ml-2 items-center justify-center",
                  isFav ? "text-yellow-400" : "text-muted-foreground/20 hover:text-yellow-400/60",
                )}
              >
                <Star className="h-3 w-3" fill={isFav ? "currentColor" : "none"} />
              </button>
              <button onClick={() => onSelect(s.name)} className="flex flex-1 min-w-0 items-center gap-2 text-left">
                <SymbolIcon symbol={s.name} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{s.name}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">{s.displayName || s.category}</span>
                </span>
              </button>
              <WatchTrend symbol={s.name} price={t ? (t.bid + t.ask) / 2 : undefined} />
              {t ? (
                <div className="flex items-center justify-end gap-1 w-20 shrink-0">
                  <div className="text-right font-mono">
                    {formatNumber((t.bid + t.ask) / 2, getPipDigits(s as { tickSize?: number | string }, s.name))}
                  </div>
                  {oneClick && (
                    <div className="hidden group-hover:flex flex-col gap-0.5 ml-1">
                      <button
                        onClick={() => handleQuickTrade("BUY")}
                        className="px-1 py-0.5 text-[8px] rounded bg-buy/20 text-buy hover:bg-buy/30 font-semibold"
                      >
                        B
                      </button>
                      <button
                        onClick={() => handleQuickTrade("SELL")}
                        className="px-1 py-0.5 text-[8px] rounded bg-sell/20 text-sell hover:bg-sell/30 font-semibold"
                      >
                        S
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <span className="text-muted-foreground">--</span>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <p lang="tr" className="p-4 text-xs text-muted-foreground">Listede parite yok. Sağ üstteki + ile ekleyin.</p>
        )}
      </div>
    </div>
  );
}
