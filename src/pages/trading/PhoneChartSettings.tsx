import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { resetChartAppearance, updateChartPreferences as set, type ChartPreferences } from "../../hooks/useChartPreferences.ts";
import { isHyperliquidMode } from "../../hyperliquid/ui/mode.ts";
import { cn } from "../../lib/utils.ts";
import { CHART_TYPES, SCALE_MODES, setChartStyle, useChartStyle } from "./chart-style.ts";
import { CHART_COLORS } from "./constants.ts";
import type { ChartSettingsDialogProps } from "./ChartSettingsDialog.tsx";

// Chart settings on phones, grouped as TradingView groups them: a list of
// sections, each opening its own page. The chart stays visible above, and every
// change shows on it at once.

type Page = "symbol" | "scales" | "canvas" | "trading" | "sessions" | "rules";

const PAGES: { id: Page; title: string; about: string }[] = [
  { id: "symbol", title: "Sembol", about: "Grafik türü, mum renkleri, hacim" },
  { id: "scales", title: "Ölçekler ve çizgiler", about: "Fiyat ölçeği, geri sayım, fiyat çizgileri" },
  { id: "canvas", title: "Görünüm", about: "Arka plan, ızgara, imleç, boşluklar" },
  { id: "trading", title: "İşlem", about: "Pozisyon, emir, TP ve SL" },
  { id: "sessions", title: "Seanslar", about: "Gün ayırıcıları, seans renkleri" },
  { id: "rules", title: "Kurallar", about: "Grafikte hesap sınırları" },
];

const PALETTE = [
  "#FFFFFF", "#D1D4DC", "#9598A1", "#5D606B", "#2A2E39", "#131722", "#000000",
  "#F23645", "#FF9800", "#FFEB3B", "#4CAF50", "#089981", "#00BCD4", "#2962FF",
  "#F7A1A7", "#FFCC80", "#FFF59D", "#A5D6A7", "#70CCBD", "#80DEEA", "#90BFF9",
  "#801922", "#E65100", "#F57F17", "#1B5E20", "#00332A", "#006064", "#0C3299",
  "#673AB7", "#9C27B0", "#E91E63", "#46D68C", "#F26D5F", "#E08A3C", "#1C1812",
];

function Title({ children }: { children: ReactNode }) {
  return <h3 className="px-4 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</h3>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 px-4">
      <span className="text-sm">{label}</span>
      <span className="flex items-center gap-2">{children}</span>
    </div>
  );
}

function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className="flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left disabled:opacity-40">
      <span className="text-sm">{label}</span>
      <span aria-hidden="true" className={cn("flex h-6 w-10 shrink-0 items-center rounded-full", checked ? "bg-primary" : "bg-secondary")}>
        <span className={cn("h-5 w-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[18px]" : "translate-x-0.5")} />
      </span>
    </button>
  );
}

/** A row of choices of which exactly one is on. */
function Choice({ label, value, options, onChange }: { label: string; value: string; options: readonly { id: string; label: string }[]; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="px-4 py-2">
      <span className="block pb-1.5 text-sm">{label}</span>
      <div className="grid grid-cols-3 gap-1.5">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)} className={cn("min-h-9 rounded-lg border px-1 text-xs", value === o.id ? "border-primary bg-primary/15 font-semibold text-primary" : "border-border text-muted-foreground")}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface Swatch {
  name: string;
  value: string;
  fallback: string;
  key: keyof ChartPreferences;
}

/** Color squares; tapping one opens the palette under its row. */
function Colors({ label, swatches, open, onOpen }: { label: string; swatches: Swatch[]; open: string; onOpen: (key: string) => void }) {
  const active = swatches.find((s) => s.key === open);
  return (
    <>
      <Row label={label}>
        {swatches.map((s) => (
          <button key={s.key} type="button" aria-label={`${label}: ${s.name}`} aria-expanded={open === s.key} onClick={() => onOpen(open === s.key ? "" : s.key)} className={cn("h-7 w-7 !min-h-0 !min-w-0 rounded-[10px] border shadow-sm", open === s.key ? "border-2 border-foreground" : "border-border")} style={{ background: s.value || s.fallback }} />
        ))}
      </Row>
      {active && (
        <div className="mx-4 mb-2 rounded-2xl border border-border bg-background p-3">
          <div className="grid grid-cols-7 gap-y-2">
            {PALETTE.map((color) => (
              <button key={color} type="button" aria-label={color} onClick={() => set({ [active.key]: color })} className={cn("h-5 w-5 !min-h-0 !min-w-0 justify-self-center rounded-[7px] border shadow-sm", active.value.toUpperCase() === color ? "border-2 border-foreground" : "border-white/10")} style={{ background: color }} />
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Özel renk
              <input type="color" value={active.value || active.fallback.slice(0, 7)} onChange={(e) => set({ [active.key]: e.target.value })} className="h-8 w-10 rounded border border-border bg-transparent p-0" />
            </label>
            <button type="button" onClick={() => set({ [active.key]: "" })} className="min-h-9 rounded-lg bg-secondary px-3 text-xs">Varsayılan</button>
          </div>
        </div>
      )}
    </>
  );
}

function PageBody({ page, props }: { page: Page; props: ChartSettingsDialogProps }) {
  const { prefs, isDark, activePlugins, onTogglePlugin, hasAccount } = props;
  const theme = isDark ? CHART_COLORS.dark : CHART_COLORS.light;
  const style = useChartStyle();
  const [open, setOpen] = useState("");
  const pick = (name: string, key: keyof ChartPreferences, fallback: string): Swatch => ({ name, key, value: prefs[key] as string, fallback });
  const colors = (label: string, swatches: Swatch[]) => <Colors label={label} swatches={swatches} open={open} onOpen={setOpen} />;
  const up = prefs.candleUpColor || theme.up;
  const down = prefs.candleDownColor || theme.down;

  if (page === "symbol") {
    return (
      <>
        <Choice label="Grafik türü" value={style.type} options={CHART_TYPES} onChange={(id) => setChartStyle({ type: id as (typeof CHART_TYPES)[number]["id"] })} />
        <Title>Mum renkleri (yükselen, düşen)</Title>
        {colors("Gövde", [pick("yükselen", "candleUpColor", theme.up), pick("düşen", "candleDownColor", theme.down)])}
        <Toggle label="Kenarlık" checked={prefs.showCandleBorders} onChange={(v) => set({ showCandleBorders: v })} />
        {prefs.showCandleBorders && colors("Kenarlık rengi", [pick("yükselen", "colorBorderUp", up), pick("düşen", "colorBorderDown", down)])}
        <Toggle label="Fitil" checked={prefs.showWicks} onChange={(v) => set({ showWicks: v })} />
        {prefs.showWicks && colors("Fitil rengi", [pick("yükselen", "colorWickUp", up), pick("düşen", "colorWickDown", down)])}
        <Title>Veri</Title>
        <Toggle label="Hacim" checked={prefs.showVolumeBars} onChange={(v) => set({ showVolumeBars: v })} />
      </>
    );
  }
  if (page === "scales") {
    return (
      <>
        <Choice label="Fiyat ölçeği" value={style.scale} options={SCALE_MODES} onChange={(id) => setChartStyle({ scale: id as (typeof SCALE_MODES)[number]["id"] })} />
        <Toggle label="Ölçeği ters çevir" checked={prefs.invertScale} onChange={(v) => set({ invertScale: v })} />
        <Title>Fiyat etiketi ve çizgileri</Title>
        <Toggle label="Mum kapanışına geri sayım" checked={prefs.showCountdown} onChange={(v) => set({ showCountdown: v })} />
        <Toggle label="Son fiyat çizgisi" checked={prefs.showLastPriceLine} onChange={(v) => set({ showLastPriceLine: v })} />
        <Toggle label="Alış çizgisi" checked={prefs.showBidLine} onChange={(v) => set({ showBidLine: v })} />
        {prefs.showBidLine && colors("Alış çizgisi rengi", [pick("alış", "colorBidLine", theme.bidLine)])}
        <Toggle label="Satış çizgisi" checked={prefs.showAskLine} onChange={(v) => set({ showAskLine: v })} />
        {prefs.showAskLine && colors("Satış çizgisi rengi", [pick("satış", "colorAskLine", theme.askLine)])}
      </>
    );
  }
  if (page === "canvas") {
    const gridOn = (key: "showGridVert" | "showGridHorz") => prefs.showGrid && prefs[key];
    // The old single grid switch stays the master one: turning a direction on turns it on too.
    const setGrid = (key: "showGridVert" | "showGridHorz", v: boolean) => {
      const other = key === "showGridVert" ? "showGridHorz" : "showGridVert";
      set(v && !prefs.showGrid ? { showGrid: true, [key]: true, [other]: false } : { [key]: v });
    };
    return (
      <>
        {colors("Arka plan", [pick("renk", "colorBackground", theme.background)])}
        <Title>Izgara</Title>
        <Toggle label="Dikey çizgiler" checked={gridOn("showGridVert")} onChange={(v) => setGrid("showGridVert", v)} />
        <Toggle label="Yatay çizgiler" checked={gridOn("showGridHorz")} onChange={(v) => setGrid("showGridHorz", v)} />
        {colors("Izgara rengi", [pick("renk", "colorGrid", theme.grid)])}
        <Title>İmleç (basılı tutunca)</Title>
        {colors("İmleç rengi", [pick("renk", "colorCrosshair", "#B2B5BE")])}
        <Choice label="Çizgi biçimi" value={prefs.crosshairStyle || "large"} options={[{ id: "large", label: "Uzun kesik" }, { id: "dashed", label: "Kesikli" }, { id: "dotted", label: "Noktalı" }, { id: "solid", label: "Düz" }]} onChange={(id) => set({ crosshairStyle: id })} />
        <Title>Eksenler</Title>
        {colors("Yazı rengi", [pick("renk", "colorScaleText", theme.text)])}
        <Choice label="Yazı boyutu" value={prefs.scaleTextSize || "10"} options={[{ id: "10", label: "Küçük" }, { id: "12", label: "Orta" }, { id: "14", label: "Büyük" }]} onChange={(id) => set({ scaleTextSize: id })} />
        <Title>Boşluklar</Title>
        <Choice label="Üst" value={prefs.marginTop || "6"} options={[{ id: "6", label: "Az" }, { id: "15", label: "Orta" }, { id: "25", label: "Çok" }]} onChange={(id) => set({ marginTop: id })} />
        <Choice label="Alt" value={prefs.marginBottom || "18"} options={[{ id: "6", label: "Az" }, { id: "18", label: "Orta" }, { id: "30", label: "Çok" }]} onChange={(id) => set({ marginBottom: id })} />
        <Choice label="Sağ (mum sayısı)" value={prefs.rightOffset || "6"} options={[{ id: "2", label: "2" }, { id: "6", label: "6" }, { id: "15", label: "15" }]} onChange={(id) => set({ rightOffset: id })} />
        <Title>Diğer</Title>
        <Toggle label="Parite filigranı" checked={prefs.showWatermark} onChange={(v) => set({ showWatermark: v })} />
      </>
    );
  }
  if (page === "trading") {
    return (
      <>
        <Toggle label="Pozisyon ve emirleri göster" checked={prefs.overlayPositionsOnChart} onChange={(v) => set({ overlayPositionsOnChart: v })} />
        <Title>Çizgi renkleri</Title>
        {colors("Pozisyon (long, short)", [pick("long", "colorPositionLong", theme.positionLong), pick("short", "colorPositionShort", theme.positionShort)])}
        {colors("Bekleyen emir", [pick("renk", "colorOrderLine", theme.orderLine)])}
        {colors("Kâr al (TP)", [pick("renk", "colorTpLine", theme.tpLine)])}
        {colors("Zarar durdur (SL)", [pick("renk", "colorSlLine", theme.slLine)])}
      </>
    );
  }
  if (page === "sessions") {
    return (
      <>
        <Toggle label="Gün ayırıcıları" disabled={!onTogglePlugin} checked={activePlugins.includes("session-breaks")} onChange={() => onTogglePlugin?.("session-breaks")} />
        <Toggle label="Seans renklendirme (Asya, Londra, New York)" disabled={!onTogglePlugin} checked={activePlugins.includes("session")} onChange={() => onTogglePlugin?.("session")} />
      </>
    );
  }
  return (
    <>
      <Toggle label="Kural seviyelerini göster" checked={prefs.challengeOverlay} onChange={(v) => set({ challengeOverlay: v })} />
      <Toggle label="Günlük zarar sınırı" disabled={!prefs.challengeOverlay} checked={prefs.challengeDailyLossLine} onChange={(v) => set({ challengeDailyLossLine: v })} />
      <Toggle label="Azami düşüş" disabled={!prefs.challengeOverlay} checked={prefs.challengeMaxDrawdownLine} onChange={(v) => set({ challengeMaxDrawdownLine: v })} />
      <Toggle label="Kâr hedefi" disabled={!prefs.challengeOverlay} checked={prefs.challengeProfitTargetLine} onChange={(v) => set({ challengeProfitTargetLine: v })} />
      {!hasAccount && <p className="px-4 py-2 text-xs text-muted-foreground">Görmek için bir hesap seç.</p>}
    </>
  );
}

export function PhoneChartSettings(props: ChartSettingsDialogProps) {
  const [page, setPage] = useState<Page | null>(null);
  // Resetting takes two taps: the first one only arms the button.
  const [armed, setArmed] = useState(false);
  const close = () => {
    setPage(null);
    setArmed(false);
    props.onClose();
  };
  const pages = isHyperliquidMode() ? PAGES.filter((p) => p.id !== "rules") : PAGES;

  return (
    <div lang="tr" className="fixed inset-0 z-[80] flex items-end" onClick={close}>
      <div role="dialog" aria-label="Grafik ayarları" onClick={(e) => e.stopPropagation()} className="flex h-[62%] w-full flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card pb-[env(safe-area-inset-bottom)] text-foreground shadow-2xl">
        <header className="flex shrink-0 items-center border-b border-border px-1">
          {page ? (
            <button type="button" aria-label="Geri" onClick={() => setPage(null)} className="flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground"><ChevronLeft className="h-5 w-5" /></button>
          ) : (
            <span className="w-3" />
          )}
          <h2 className="flex-1 text-sm font-semibold">{page ? pages.find((p) => p.id === page)!.title : "Grafik ayarları"}</h2>
          <button type="button" aria-label="Kapat" onClick={close} className="flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto pb-3">
          {page ? (
            <PageBody key={page} page={page} props={props} />
          ) : (
            <>
              {pages.map((p) => (
                <button key={p.id} type="button" onClick={() => setPage(p.id)} className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-border px-4 text-left active:bg-secondary">
                  <span>
                    <span className="block text-sm font-medium">{p.title}</span>
                    <span className="block text-[11px] text-muted-foreground">{p.about}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  if (!armed) return setArmed(true);
                  resetChartAppearance();
                  setChartStyle({ type: "candles", scale: "normal" });
                  setArmed(false);
                }}
                className="min-h-12 w-full px-4 text-left text-sm text-sell"
              >
                {armed ? "Onaylamak için tekrar dokun" : "Tüm ayarları varsayılana döndür"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
