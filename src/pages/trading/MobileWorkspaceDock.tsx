import { useState, type ReactNode } from "react";
import { Activity, ArrowUpDown, BookOpen, ChartNoAxesCombined, ChevronLeft, ChevronRight, Code2, Ellipsis, FlaskConical, Globe, List, Newspaper, Wallet, X } from "lucide-react";
import { INDICATOR_REGISTRY, type IndicatorType } from "../../lib/indicators.ts";
import { cn } from "../../lib/utils.ts";

type CoreSheet = "watchlist" | "trade" | "portfolio" | "more" | "indicators" | "news" | "backtest";
type ExtraSheet = "journal" | "calendar" | "script";
type MobileSheet = CoreSheet | ExtraSheet;
type MobileNavItem = { id: MobileSheet | "chart"; label: string; icon: typeof List };

interface MobileWorkspaceDockProps {
  activeIndicators: IndicatorType[];
  onToggleIndicator: (type: IndicatorType) => void;
  watchlist: (close: () => void) => ReactNode;
  /** Order ticket shown in a bottom sheet; the nav's primary "İşlem" action. */
  trade?: (close: () => void) => ReactNode;
  portfolio: ReactNode;
  news?: ReactNode | null;
  /** Session replay controls; on phones they live in the "Daha" sheet instead of the chart toolbar. */
  replay?: ReactNode | null;
  /** Full-screen strategy tester, separate from the compact portfolio sheet. */
  backtest?: ReactNode | null;
  /** Extra tools listed under "Daha", each opening as its own panel. */
  extras?: { id: ExtraSheet; content: ReactNode }[];
  /** Rows at the bottom of the "Daha" panel, e.g. the theme switch. */
  settings?: ReactNode;
}

const NAV_ITEMS: MobileNavItem[] = [
  { id: "chart", label: "Grafik", icon: ChartNoAxesCombined },
  { id: "backtest", label: "Backtest", icon: FlaskConical },
  { id: "watchlist", label: "Piyasalar", icon: List },
  { id: "trade", label: "İşlem", icon: ArrowUpDown },
  { id: "portfolio", label: "Pozisyon", icon: Wallet },
  { id: "more", label: "Daha", icon: Ellipsis },
];

const TITLES: Record<MobileSheet, string> = {
  watchlist: "Piyasalar",
  trade: "Emir",
  portfolio: "Pozisyonlar ve emirler",
  more: "Daha fazla",
  indicators: "Göstergeler",
  news: "Haberler",
  backtest: "Strategy Tester",
  journal: "Günlük",
  calendar: "Takvim",
  script: "Pine Editör",
};

const EXTRA_ICONS = { journal: BookOpen, calendar: Globe, script: Code2 };

/** Full-screen page above the bottom navigation; dialogs (z-50) still open on top of it. */
const PAGE = "fixed inset-x-0 top-0 bottom-[calc(3.25rem+env(safe-area-inset-bottom))] z-[45] flex flex-col overflow-hidden bg-card pt-[env(safe-area-inset-top)] landscape:max-h-[calc(100dvh-2.75rem)]";

export function MobileWorkspaceDock({
  activeIndicators,
  onToggleIndicator,
  watchlist,
  trade,
  portfolio,
  news = null,
  replay = null,
  backtest = null,
  extras = [],
  settings,
}: MobileWorkspaceDockProps) {
  const [activeSheet, setActiveSheet] = useState<MobileSheet | null>(null);

  const close = () => setActiveSheet(null);
  const inMore = activeSheet === "indicators" || activeSheet === "news" || extras.some((e) => e.id === activeSheet);

  return (
    <div className="md:hidden">
      {activeSheet && activeSheet !== "backtest" && (
          <section
            id="mobile-workspace-panel"
            role="dialog"
            aria-modal="true"
            aria-label={TITLES[activeSheet]}
            className={PAGE}
          >
            <header className="flex shrink-0 items-center justify-between border-b border-border py-1 pl-4 pr-2">
              <div className="flex items-center gap-1">
                {inMore && (
                  <button type="button" aria-label="Geri" onClick={() => setActiveSheet("more")} className="-ml-3 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground">
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                )}
                <h2 className="text-base font-semibold">{TITLES[activeSheet]}</h2>
              </div>
              <button
                type="button"
                aria-label="Paneli kapat"
                onClick={close}
                className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            {activeSheet === "watchlist" && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {watchlist(close)}
              </div>
            )}

            {activeSheet === "indicators" && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
                <p className="mb-3 text-xs text-muted-foreground">
                  Göstergeye dokunarak grafiğe ekle veya kaldır.
                </p>
                <div className="space-y-2">
                  {(["overlay", "below"] as const).map((pane) => (
                    <section key={pane}>
                      <h3 className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {pane === "overlay" ? "Grafiğin üstünde" : "Ayrı panel"}
                      </h3>
                      <div className="overflow-hidden rounded-lg border border-border">
                        {INDICATOR_REGISTRY.filter((indicator) => indicator.pane === pane).map((indicator) => {
                          const active = activeIndicators.includes(indicator.type);
                          return (
                            <button
                              key={indicator.type}
                              type="button"
                              aria-pressed={active}
                              onClick={() => onToggleIndicator(indicator.type)}
                              className="flex min-h-12 w-full items-center gap-3 border-b border-border/60 px-3 py-2 text-left last:border-b-0 hover:bg-secondary active:bg-secondary"
                            >
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: indicator.color }}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium">{indicator.label}</span>
                                <span className="block text-[10px] text-muted-foreground">{indicator.type}</span>
                              </span>
                              <span className={cn(
                                "rounded-full px-2 py-1 text-[10px] font-semibold",
                                active ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground",
                              )}>
                                {active ? "Ekli" : "Ekle"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              </div>
            )}

            {activeSheet === "trade" && trade && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
                {trade(close)}
              </div>
            )}

            {activeSheet === "more" && (
              <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                {([
                  { id: "indicators", label: "Göstergeler", icon: Activity, show: true },
                  { id: "news", label: "Haberler", icon: Newspaper, show: news != null },
                  ...extras.map((e) => ({ id: e.id, label: TITLES[e.id], icon: EXTRA_ICONS[e.id], show: true })),
                ] as { id: MobileSheet; label: string; icon: typeof List; show: boolean }[])
                  .filter((item) => item.show)
                  .map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveSheet(id)}
                      className="flex min-h-14 w-full items-center gap-3 rounded-lg px-3 text-left hover:bg-secondary active:bg-secondary"
                    >
                      <Icon className="h-5 w-5 text-muted-foreground" />
                      <span className="flex-1 text-sm font-medium">{label}</span>
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </button>
                  ))}
                {settings}
                {replay != null && (
                  <section className="mt-2 border-t border-border/60 px-1 pt-3">
                    <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Replay</h3>
                    <div className="overflow-x-auto no-scrollbar">{replay}</div>
                  </section>
                )}
              </div>
            )}

            {activeSheet === "portfolio" && (
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
                {portfolio}
              </div>
            )}

            {activeSheet === "news" && news != null && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
                {news}
              </div>
            )}
            {extras.map((extra) => activeSheet === extra.id && (
              <div key={extra.id} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
                {extra.content}
              </div>
            ))}
          </section>
      )}

      {backtest != null && (
          <section
            id="mobile-backtest-panel"
            role="dialog"
            aria-modal={activeSheet === "backtest"}
            aria-label={TITLES.backtest}
            className={activeSheet === "backtest" ? PAGE : "hidden"}
            hidden={activeSheet !== "backtest"}
          >
            <header className="flex shrink-0 items-center justify-between border-b border-border py-1 pl-4 pr-2">
              <div className="flex items-center gap-1">
                <h2 className="text-base font-semibold">{TITLES.backtest}</h2>
              </div>
              <button
                type="button"
                aria-label="Paneli kapat"
                onClick={close}
                className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
              {backtest}
            </div>
          </section>
      )}

      <nav
        aria-label="Mobil çalışma alanı"
        className={"safe-area-bottom fixed inset-x-0 bottom-0 z-[70] grid " + (backtest != null ? "grid-cols-6" : "grid-cols-5") + " border-t border-border bg-card/95 px-1 pt-1 shadow-[0_-8px_24px_rgba(0,0,0,0.18)] backdrop-blur-xl"}
      >
        {NAV_ITEMS.filter((item) => (item.id !== "trade" || trade != null) && (item.id !== "backtest" || backtest != null)).map(({ id, label, icon: Icon }) => {
          const selected = id !== "chart" && (activeSheet === id || (id === "more" && inMore));
          const primary = id === "trade";
          return (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-expanded={id === "chart" ? undefined : selected}
              aria-controls={id === "chart" ? undefined : id === "backtest" ? "mobile-backtest-panel" : "mobile-workspace-panel"}
              aria-haspopup={id === "chart" ? undefined : "dialog"}
              aria-current={id === "chart" ? "page" : undefined}
              onClick={() => setActiveSheet((current) => (id === "chart" ? null : current === id ? null : id))}
              className={cn(
                "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-medium transition-colors",
                selected || primary ? "text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {primary ? (
                <span className="flex h-7 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Icon className="h-4 w-4" strokeWidth={2.25} />
                </span>
              ) : (
                <Icon className="h-5 w-5" strokeWidth={id === "chart" ? 2.25 : 2} />
              )}
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
