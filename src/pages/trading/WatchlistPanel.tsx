import { askForAccount } from "../../components/axin/account-panel.ts";
import { roundToStep } from "../../crypto/core/math.ts";
import { lazy, Suspense, useState, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { Pin, Plus, Search, Trash2 } from "lucide-react";
import { useLongPress } from "../../hooks/useLongPress.ts";
import { usePlaceOrder } from "../../services/queries.ts";
import { formatNumber, cn } from "../../lib/utils.ts";
import { WatchTrend } from "./WatchTrend.tsx";
import { SymbolIcon } from "../../components/axin/SymbolIcon.tsx";
import { getPipDigits } from "./utils.ts";
import { toast } from "../../services/toast.ts";
import { getAdapter, hasAdapter } from "../../adapter/registry.ts";
import { useWatchlists } from "./watchlists.ts";
import { AddPairs } from "./AddPairs.tsx";
import { MarketInfo } from "./MarketInfo.tsx";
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

const MENU_WIDTH = 208;
const MENU_HEIGHT = 96;

/** A small panel over the held pair itself, above it when there is room. */
function RowMenu({ name, box, pinned, onPin, onRemove, onClose }: {
  name: string;
  box: DOMRect;
  pinned: boolean;
  onPin: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const above = box.top - MENU_HEIGHT - 4;
  // Lifting the finger that opened the menu clicks too; only a fresh press closes.
  const pressed = useRef(false);
  const act = (run: () => void) => () => {
    run();
    onClose();
  };
  const item = "flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm active:bg-secondary";
  return createPortal(
    <div className="fixed inset-0 z-[80]" onPointerDown={() => { pressed.current = true; }} onClick={() => pressed.current && onClose()} onContextMenu={(e) => e.preventDefault()}>
      <div
        role="menu"
        aria-label={name}
        lang="tr"
        onClick={(e) => e.stopPropagation()}
        className="fixed select-none rounded-xl border border-border bg-card p-1 text-foreground shadow-2xl"
        style={{
          width: MENU_WIDTH,
          left: Math.max(8, Math.min(box.left + 40, window.innerWidth - MENU_WIDTH - 8)),
          top: above > 8 ? above : box.bottom + 4,
        }}
      >
        <button type="button" role="menuitem" onClick={act(onPin)} className={item}>
          <Pin className="h-4 w-4" /> {pinned ? "Sabitlemeyi kaldır" : "Üste sabitle"}
        </button>
        <button type="button" role="menuitem" onClick={act(onRemove)} className={cn(item, "text-sell")}>
          <Trash2 className="h-4 w-4" /> Listeden sil
        </button>
      </div>
    </div>,
    // Styles are scoped to the app's root, so the portal stays inside it.
    document.querySelector(".opencharts") ?? document.body,
  );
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

  // "Tümü" is every loaded pair the user has not taken off; named lists hold their own.
  const lists = useWatchlists((w) => w.lists);
  const hidden = useWatchlists((w) => w.hidden);
  const activeId = useWatchlists((w) => w.active);
  const openList = useWatchlists((w) => w.open);
  const createList = useWatchlists((w) => w.create);
  const removeList = useWatchlists((w) => w.remove);
  const setShown = useWatchlists((w) => w.setShown);
  const pinned = useWatchlists((w) => w.pinned);
  const togglePin = useWatchlists((w) => w.togglePin);
  const [menu, setMenu] = useState<{ name: string; box: DOMRect } | null>(null);
  const openMenu = useCallback((name: string, box: DOMRect) => setMenu({ name, box }), []);
  const hold = useLongPress(openMenu);
  const list = lists.find((l) => l.id === activeId);
  const isShown = useCallback(
    (name: string) => (list ? list.symbols.includes(name) : !hidden.includes(name)),
    [list, hidden],
  );
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  const [newName, setNewName] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const needle = filter.toLowerCase();
    const shown = symbols.filter(
      (sym) =>
        isShown(sym.name) &&
        sym.isActive !== false &&
        `${sym.name} ${sym.displayName ?? ""}`.toLowerCase().includes(needle),
    );
    // Pinned first, in the order they were pinned.
    const rank = (name: string) => (pinned.indexOf(name) + 1 || pinned.length + 1);
    return shown.sort((a, b) => rank(a.name) - rank(b.name));
  }, [symbols, filter, isShown, pinned]);

  if (adding) {
    return (
      <AddPairs
        symbols={symbols}
        isShown={isShown}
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
      <div lang="tr" className="shrink-0 pl-3 pr-1">
        <div className="flex h-12 items-center">
          <h3 className="flex-1">
            <span className="rv-brand text-lg font-bold tracking-tight">RevanView</span>
          </h3>
          <button
            type="button"
            aria-label="Listede ara"
            aria-expanded={searching}
            onClick={() => {
              setSearching((v) => !v);
              setFilter("");
            }}
            className={cn("flex h-11 w-11 items-center justify-center rounded-lg active:bg-secondary", searching && "text-primary")}
          >
            <Search className="h-5 w-5" />
          </button>
        </div>
        {searching && (
          <input autoFocus aria-label="Listede ara" placeholder="Ara..." value={filter} onChange={(e) => setFilter(e.target.value)} className="mb-2 w-full pr-2 text-sm" />
        )}
      </div>
      <div lang="tr" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border px-2 py-1.5 text-xs no-scrollbar">
        {[{ id: null, name: "Tümü" }, ...lists].map((tab) => (
          <button
            key={tab.id ?? "all"}
            type="button"
            aria-pressed={(list?.id ?? null) === tab.id}
            onClick={() => openList(tab.id)}
            className={cn(
              "h-7 shrink-0 whitespace-nowrap rounded-full px-3 font-medium",
              (list?.id ?? null) === tab.id ? "bg-foreground text-background" : "bg-secondary text-muted-foreground",
            )}
          >
            {tab.name}
          </button>
        ))}
        {newName === null ? (
          <button type="button" onClick={() => setNewName("")} className="flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-border px-3 text-muted-foreground">
            <Plus className="h-3 w-3" /> Yeni liste
          </button>
        ) : (
          <form
            className="flex shrink-0 items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              createList(newName);
              setNewName(null);
            }}
          >
            <input
              autoFocus
              aria-label="Liste adı"
              placeholder="Liste adı"
              maxLength={24}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setNewName(null)}
              className="h-7 w-28 text-xs"
            />
            <button type="submit" className="h-7 rounded-full bg-foreground px-3 font-medium text-background">
              {newName.trim() ? "Ekle" : "Vazgeç"}
            </button>
          </form>
        )}
      </div>
      <MarketInfo symbol={selectedSymbol} />
      <div className="flex-1 overflow-y-auto">
        {filtered.map((s) => {
          const t = ticks[s.name];
          const handleQuickTrade = (side: "BUY" | "SELL") => {
            if (!isFeedConnected) {
              toast.warning("No Data Feed", "Cannot trade while disconnected");
              return;
            }
            if (!accountId) {
              if (askForAccount()) return;
              toast.warning("No Account", "Select an account first");
              return;
            }
            // A leveraged feed sizes quick trades by value: 0.1 means nothing across coins.
            const terms = hasAdapter() ? getAdapter().trading?.derivatives?.terms(s.name) : undefined;
            const price = ticks[s.name]?.ask;
            const quantity = terms && price ? roundToStep(100 / price, terms.quantityStep, "down") : 0.1;
            placeOrder.mutate(
              {
                accountId,
                symbol: s.name,
                side,
                type: "MARKET",
                quantity,
              },
              {
                onSuccess: () => toast.success("Quick Trade", `${side} ${quantity} ${s.name}`),
                onError: (err: unknown) =>
                  toast.error("Trade Failed", (err as { message?: string })?.message || "Failed"),
              },
            );
          };
          return (
            <div
              key={s.id || s.name}
              {...hold.bind(s.name)}
              className={cn(
                "select-none [-webkit-touch-callout:none]",
                "w-full flex items-center justify-between px-3 py-1.5 text-xs hover:bg-secondary border-b border-border/30 group",
                s.name === selectedSymbol && "bg-secondary",
              )}
            >
              <button onClick={() => !hold.held() && onSelect(s.name)} className="flex flex-1 min-w-0 items-center gap-2 text-left">
                <SymbolIcon symbol={s.name} />
                <span className="min-w-0">
                  <span className="flex items-center gap-1 font-semibold"><span className="truncate">{s.name}</span>{pinned.includes(s.name) && <Pin aria-label="Sabit" className="h-3 w-3 shrink-0 text-primary" />}</span>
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
        <div lang="tr" className="px-3 py-2">
          {filtered.length === 0 && !filter && (
            <p className="pb-2 text-xs text-muted-foreground">Bu listede henüz parite yok.</p>
          )}
          <button type="button" onClick={() => setAdding(true)} className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border text-xs text-muted-foreground active:bg-secondary">
            <Plus className="h-4 w-4" /> Parite ekle
          </button>
          {list && (
            <button type="button" onClick={() => removeList(list.id)} className="mt-1 h-9 w-full text-xs text-muted-foreground">
              “{list.name}” listesini sil
            </button>
          )}
        </div>
      </div>
      {menu && (
        <RowMenu
          name={menu.name}
          box={menu.box}
          pinned={pinned.includes(menu.name)}
          onPin={() => togglePin(menu.name)}
          onRemove={() => setShown(menu.name, false)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
