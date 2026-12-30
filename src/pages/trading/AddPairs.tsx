import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Plus } from "lucide-react";
import { getAdapter } from "../../adapter/registry.ts";
import { SymbolIcon } from "../../components/axin/SymbolIcon.tsx";
import { queryKeys } from "../../services/queries.ts";
import { useTradingStore } from "../../services/trading-store.ts";
import { toast } from "../../services/toast.ts";
import { cn, formatCurrency } from "../../lib/utils.ts";

const LIMIT = 100;
const MARKETS: Array<[string, string]> = [["usdm", "USDT-M"], ["spot", "Spot"], ["coinm", "COIN-M"]];
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** The "+" view of the market list: every pair the feed offers, with a toggle per row. */
export function AddPairs({
  symbols,
  isShown,
  onToggle,
  onSelect,
  onBack,
}: {
  symbols: Array<{ name: string; displayName?: string | null }>;
  isShown: (name: string) => boolean;
  onToggle: (name: string, show: boolean) => void;
  onSelect: (name: string) => void;
  onBack: () => void;
}) {
  const feed = getAdapter().marketData.catalog;
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [market, setMarket] = useState("usdm");
  const catalog = useQuery({
    queryKey: ["pair-catalog"],
    queryFn: () => feed!.list(),
    enabled: Boolean(feed),
    staleTime: 60_000,
    retry: 1,
  });

  const known = new Map(symbols.map((s) => [s.name, s]));
  // Without a catalog (sample data) the list is what the terminal already has.
  const entries = catalog.data ?? symbols.map((s) => ({ name: s.name, price: undefined, changePct: undefined, volume: undefined, market: undefined }));
  const markets = entries.some((e) => e.market === "spot" || e.market === "coinm");
  const needle = query.trim().toUpperCase();
  const matches = entries.filter((e) => !markets || e.market === market).filter(
    (e) => !needle || e.name.includes(needle) || (known.get(e.name)?.displayName ?? "").toUpperCase().includes(needle),
  );

  /** Puts the pair on the list, asking the feed for it first if it is new. */
  const show = async (name: string): Promise<boolean> => {
    if (!known.has(name)) {
      setBusy(name);
      try {
        await feed!.add(name);
        await queryClient.invalidateQueries({ queryKey: queryKeys.market.symbols });
        await useTradingStore.getState().loadSymbols();
      } catch {
        toast.error("Parite eklenemedi", `${name} için Binance'ten bilgi alınamadı.`);
        return false;
      } finally {
        setBusy(null);
      }
    }
    onToggle(name, true);
    return true;
  };

  return (
    <div lang="tr" className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-border bg-secondary px-1 py-1">
        <button type="button" aria-label="Listeye dön" onClick={onBack} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-background">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <input autoFocus aria-label="Parite ara" placeholder="Parite ara (BTC, DOGE…)" value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 text-sm" />
      </div>
      {markets && (
        <div className="flex gap-1 border-b border-border px-2 py-1.5 text-xs">
          {MARKETS.map(([id, name]) => (
            <button key={id} type="button" aria-pressed={market === id} onClick={() => setMarket(id)} className={cn("h-7 flex-1 rounded-full font-medium", market === id ? "bg-foreground text-background" : "bg-secondary text-muted-foreground")}>
              {name}
            </button>
          ))}
        </div>
      )}
      {catalog.isLoading && <p className="p-4 text-xs text-muted-foreground">Binance pariteleri yükleniyor…</p>}
      {catalog.isError && <p className="p-4 text-xs text-sell">Binance parite listesine ulaşılamadı. Aşağıda yalnızca yüklü pariteler var.</p>}
      <div className="flex-1 overflow-y-auto">
        {matches.slice(0, LIMIT).map((e) => {
          const on = known.has(e.name) && isShown(e.name);
          return (
            <div key={e.name} className="flex items-center gap-2 border-b border-border/30 pl-3 pr-1 text-xs">
              <button type="button" disabled={busy !== null} onClick={() => void show(e.name).then((ok) => ok && onSelect(e.name))} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 text-left">
                <SymbolIcon symbol={e.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{e.name}</span>
                  <span className="block truncate text-[10px] text-muted-foreground">
                    {e.volume != null ? `24s hacim $${compact.format(e.volume)}` : known.get(e.name)?.displayName}
                  </span>
                </span>
                {e.changePct != null && (
                  <span className={cn("shrink-0 text-right font-mono", e.changePct >= 0 ? "text-buy" : "text-sell")}>
                    <span className="block text-foreground">{e.price != null && e.price >= 1 ? formatCurrency(e.price).replace("$", "") : e.price}</span>
                    {`${e.changePct >= 0 ? "+" : ""}${e.changePct.toFixed(2)}%`}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-pressed={on}
                aria-label={on ? `${e.name} listeden çıkar` : `${e.name} listeye ekle`}
                disabled={busy !== null}
                onClick={() => (on ? onToggle(e.name, false) : void show(e.name))}
                className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-secondary", on ? "text-primary" : "text-muted-foreground", busy === e.name && "animate-pulse")}
              >
                {on ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              </button>
            </div>
          );
        })}
        {!catalog.isLoading && matches.length === 0 && <p className="p-4 text-xs text-muted-foreground">Eşleşen parite yok.</p>}
        {matches.length > LIMIT && <p className="p-3 text-[10px] text-muted-foreground">Hacme göre ilk {LIMIT} parite. Diğerleri için arayın.</p>}
      </div>
    </div>
  );
}
