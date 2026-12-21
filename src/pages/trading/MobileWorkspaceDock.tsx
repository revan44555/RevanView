import { useState, type ReactNode } from "react";
import { Activity, ChartNoAxesCombined, List, Newspaper, Wallet, X } from "lucide-react";
import { INDICATOR_REGISTRY, type IndicatorType } from "../../lib/indicators.ts";
import { cn } from "../../lib/utils.ts";

type MobileSheet = "watchlist" | "indicators" | "portfolio" | "news";
type MobileNavItem = { id: MobileSheet | "chart"; label: string; icon: typeof List };

interface MobileWorkspaceDockProps {
  activeIndicators: IndicatorType[];
  onToggleIndicator: (type: IndicatorType) => void;
  watchlist: (close: () => void) => ReactNode;
  portfolio: ReactNode;
  news?: ReactNode | null;
}

const NAV_ITEMS: MobileNavItem[] = [
  { id: "watchlist", label: "Watchlist", icon: List },
  { id: "chart", label: "Grafik", icon: ChartNoAxesCombined },
  { id: "portfolio", label: "Portfolio", icon: Wallet },
  { id: "indicators", label: "Indicators", icon: Activity },
  { id: "news", label: "News", icon: Newspaper },
];

const TITLES: Record<MobileSheet, string> = {
  watchlist: "Market watchlist",
  indicators: "Chart indicators",
  portfolio: "Positions and orders",
  news: "Market news",
};

export function MobileWorkspaceDock({
  activeIndicators,
  onToggleIndicator,
  watchlist,
  portfolio,
  news = null,
}: MobileWorkspaceDockProps) {
  const [activeSheet, setActiveSheet] = useState<MobileSheet | null>(null);

  const close = () => setActiveSheet(null);

  return (
    <div className="md:hidden">
      {activeSheet && (
        <div
          className="fixed inset-0 z-[80] flex items-end bg-black/55"
          onClick={close}
          data-testid="mobile-workspace-backdrop"
        >
          <section
            id="mobile-workspace-panel"
            role="dialog"
            aria-modal="true"
            aria-label={TITLES[activeSheet]}
            className="flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-8 rounded-full bg-muted-foreground/35" />
                <h2 className="text-sm font-semibold">{TITLES[activeSheet]}</h2>
              </div>
              <button
                type="button"
                aria-label="Close mobile workspace panel"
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
                  Select an indicator to add it to or remove it from the active chart.
                </p>
                <div className="space-y-2">
                  {(["overlay", "below"] as const).map((pane) => (
                    <section key={pane}>
                      <h3 className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {pane === "overlay" ? "On chart" : "Separate pane"}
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
                                {active ? "Added" : "Add"}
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

            {activeSheet === "portfolio" && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {portfolio}
              </div>
            )}

            {activeSheet === "news" && news != null && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
                {news}
              </div>
            )}
          </section>
        </div>
      )}

      <nav
        aria-label="Mobile trading workspace"
        className={cn("safe-area-bottom fixed inset-x-0 bottom-0 z-[70] grid border-t border-border bg-card/95 px-1 pt-1 shadow-[0_-8px_24px_rgba(0,0,0,0.18)] backdrop-blur-xl", news != null ? "grid-cols-5" : "grid-cols-4")}
      >
        {NAV_ITEMS.filter((item) => item.id !== "news" || news != null).map(({ id, label, icon: Icon }) => {
          const selected = id !== "chart" && activeSheet === id;
          return (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-expanded={id === "chart" ? undefined : selected}
              aria-controls={id === "chart" ? undefined : "mobile-workspace-panel"}
              aria-haspopup={id === "chart" ? undefined : "dialog"}
              aria-current={id === "chart" ? "page" : undefined}
              onClick={() => setActiveSheet((current) => (id === "chart" ? null : current === id ? null : id))}
              className={cn(
                "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-medium transition-colors",
                selected ? "text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className={cn("h-4 w-4", id === "chart" && "h-[18px] w-[18px]")} strokeWidth={id === "chart" ? 2.25 : 2} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
