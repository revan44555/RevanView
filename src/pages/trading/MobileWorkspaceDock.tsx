import { ChartStylePicker } from "../../components/axin/ChartStylePicker.tsx";
import { useState, type ReactNode } from "react";
import { Activity, CandlestickChart, BookOpen, ChartNoAxesCombined, ChevronLeft, ChevronRight, Code2, Ellipsis, List, Wallet } from "lucide-react";
import { updateChartPreferences, useChartPreferences } from "../../hooks/useChartPreferences.ts";
import { INDICATOR_REGISTRY, type IndicatorType } from "../../lib/indicators.ts";
import { cn } from "../../lib/utils.ts";

type CoreSheet = "watchlist" | "trade" | "portfolio" | "more" | "indicators" | "analysis" | "style";
type ExtraSheet = "journal" | "script";
type MobileSheet = CoreSheet | ExtraSheet;
type MobileNavItem = { id: MobileSheet | "chart"; label: string; icon: typeof List };

interface MobileWorkspaceDockProps {
  activeIndicators: IndicatorType[];
  onToggleIndicator: (type: IndicatorType) => void;
  watchlist: (close: () => void) => ReactNode;
  /** Order ticket, opened from the chart toolbar. */
  trade?: (close: () => void) => ReactNode;
  portfolio: ReactNode;
  /** Toolbar pinned under the chart. */
  chartBar?: (open: { trade: () => void; analysis: () => void }) => ReactNode;
  /** Extra tiles of the analysis centre, next to the indicators. */
  tools?: { label: string; icon: typeof List; run: () => void }[];
  /** Extra tools listed under "Daha", each opening as its own panel. */
  extras?: { id: ExtraSheet; content: ReactNode }[];
  /** Rows of "Daha" that open something of their own. */
  moreRows?: { label: string; icon: typeof List; run: () => void }[];
  /** Small buttons at the top right of the "Daha" panel, e.g. the theme switch. */
  settings?: ReactNode;
}

const NAV_ITEMS: MobileNavItem[] = [
  { id: "watchlist", label: "Watchlist", icon: List },
  { id: "chart", label: "Chart", icon: ChartNoAxesCombined },
  { id: "portfolio", label: "Pozisyon", icon: Wallet },
  { id: "more", label: "Daha", icon: Ellipsis },
];

const TITLES: Record<MobileSheet, string> = {
  watchlist: "Watchlist",
  trade: "Emir",
  portfolio: "Pozisyonlar ve emirler",
  more: "Daha fazla",
  indicators: "Göstergeler",
  analysis: "Analiz merkezi",
  style: "Grafik türü",
  journal: "Günlük",
  script: "Pine Editör",
};

const EXTRA_ICONS = { journal: BookOpen, script: Code2 };

const GROUP = "divide-y divide-border overflow-hidden rounded-xl border border-border";

function Row({ icon: Icon, label, onClick, chevron = false }: { icon: typeof List; label: string; onClick: () => void; chevron?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="flex h-11 w-full items-center gap-3 px-3 text-left text-sm active:bg-secondary">
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="flex-1">{label}</span>
      {chevron && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
    </button>
  );
}

/** Full-screen page above the bottom navigation; dialogs (z-50) still open on top of it. */
const PAGE = "fixed inset-x-0 top-0 bottom-[calc(3.25rem+env(safe-area-inset-bottom))] landscape:bottom-[calc(2.5rem+env(safe-area-inset-bottom))] z-[45] flex flex-col overflow-hidden bg-card pt-[env(safe-area-inset-top)] landscape:max-h-[calc(100dvh-2.75rem)]";

export function MobileWorkspaceDock({
  activeIndicators,
  onToggleIndicator,
  watchlist,
  trade,
  portfolio,
  chartBar,
  tools = [],
  extras = [],
  settings,
  moreRows = [],
}: MobileWorkspaceDockProps) {
  const [activeSheet, setActiveSheet] = useState<MobileSheet | null>(null);

  const close = () => setActiveSheet(null);
  const prefs = useChartPreferences();
  const inMore = extras.some((e) => e.id === activeSheet);
  const parent: MobileSheet | null = activeSheet === "indicators" || activeSheet === "style" ? "analysis" : inMore ? "more" : null;

  return (
    <div className="md:hidden">
      {activeSheet && (
          <section
            id="mobile-workspace-panel"
            role="dialog"
            aria-modal="true"
            aria-label={TITLES[activeSheet]}
            className={PAGE}
          >
            {/* Top-level pages have no header: the bottom bar closes them. The ticket opens from the chart, so it needs a way back. */}
            {(parent || activeSheet === "trade" || activeSheet === "analysis") && (
              <header lang="tr" className="flex shrink-0 items-center border-b border-border px-1">
                <button type="button" aria-label="Geri" onClick={() => setActiveSheet(parent)} className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground">
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <h2 className="text-sm font-semibold">{TITLES[activeSheet]}</h2>
              </header>
            )}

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
                  <button
                    type="button"
                    aria-pressed={prefs.showVolumeBars}
                    onClick={() => updateChartPreferences({ showVolumeBars: !prefs.showVolumeBars })}
                    className="flex h-11 w-full items-center gap-3 rounded-lg border border-border px-3 text-left text-sm"
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-muted-foreground" />
                    <span className="flex-1 font-medium">Hacim</span>
                    <span className={cn("rounded-full px-2 py-1 text-[10px] font-semibold", prefs.showVolumeBars ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground")}>
                      {prefs.showVolumeBars ? "Ekli" : "Ekle"}
                    </span>
                  </button>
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
                              className="flex min-h-10 w-full items-center gap-3 border-b border-border/60 px-3 py-2 text-left last:border-b-0 hover:bg-secondary active:bg-secondary"
                            >
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: indicator.color }}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium">{indicator.label}</span>
                                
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

            {activeSheet === "analysis" && (
              <div lang="tr" className="min-h-0 flex-1 overflow-y-auto p-3">
                <div className={GROUP}>
                  <Row icon={Activity} label="Göstergeler" onClick={() => setActiveSheet("indicators")} chevron />
                  <Row icon={CandlestickChart} label="Grafik türü" onClick={() => setActiveSheet("style")} chevron />
                  {tools.map(({ label, icon, run }) => (
                    <Row key={label} icon={icon} label={label} onClick={() => { close(); run(); }} />
                  ))}
                </div>
              </div>
            )}

            {activeSheet === "style" && <div className="min-h-0 flex-1 overflow-y-auto"><ChartStylePicker /></div>}

            {activeSheet === "more" && (
              <div lang="tr" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">{TITLES.more}</h2>
                  {settings}
                </div>
                <div className={GROUP}>
                  {moreRows.map(({ label, icon, run }) => (
                    <Row key={label} icon={icon} label={label} onClick={() => { close(); run(); }} />
                  ))}
                  {extras.map(({ id }) => (
                    <Row key={id} icon={EXTRA_ICONS[id]} label={TITLES[id]} onClick={() => setActiveSheet(id)} chevron />
                  ))}
                </div>
              </div>
            )}

            {activeSheet === "portfolio" && (
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
                {portfolio}
              </div>
            )}
            {extras.map((extra) => activeSheet === extra.id && (
              <div key={extra.id} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
                {extra.content}
              </div>
            ))}
          </section>
      )}

      {chartBar && !activeSheet && (
        <div className="fixed inset-x-0 bottom-[calc(3.25rem+env(safe-area-inset-bottom))] landscape:bottom-[calc(2.5rem+env(safe-area-inset-bottom))] z-[44] border-t border-border bg-card">
          {chartBar({ trade: () => setActiveSheet("trade"), analysis: () => setActiveSheet("analysis") })}
        </div>
      )}

      <nav
        aria-label="Mobil çalışma alanı"
        className="safe-area-bottom fixed inset-x-0 bottom-0 z-[70] grid grid-cols-4 border-t border-border bg-card/95 px-1 pt-1 shadow-[0_-8px_24px_rgba(0,0,0,0.18)] backdrop-blur-xl"
      >
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const selected = id !== "chart" && (activeSheet === id || (id === "more" && inMore));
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
                "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[11px] font-medium transition-colors",
                selected ? "text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-5 w-5" strokeWidth={id === "chart" ? 2.25 : 2} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
