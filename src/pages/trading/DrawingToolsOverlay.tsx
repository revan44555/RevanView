import {
  Bell,
  ChevronsDown,
  ChevronsUp,
  Copy,
  GripVertical,
  Type,
  Pencil,
  PaintBucket,
  Ellipsis,
  Lock,
  LockOpen,
  type LucideIcon,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useDragOffset } from "../../hooks/useDragOffset.ts";
import { FIB_EXT_LEVELS, FIB_LEVELS } from "../../lib/chart-plugins/drawing-tools/resolve.ts";
import { cn } from "../../lib/utils.ts";
import {
  DRAWING_COLORS,
  DRAWING_WIDTHS,
  type DrawingLine,
  type DrawingLineStyle,
} from "./constants.ts";
import { DrawingColorPanel } from "./DrawingColorPanel.tsx";
import {
  type DrawingTemplate,
  getTemplates,
  isPhone,
  saveTemplate,
  setTypeDefault,
} from "./drawingStyles.ts";

// ── Floating toolbar (TradingView-style) shown while a drawing is selected ──

export interface DrawingToolbarProps {
  drawing: DrawingLine;
  onUpdate: (d: DrawingLine) => void;
  onClone: () => void;
  onRemove: () => void;
  onOpenSettings: () => void;
}

const LINE_STYLES: Array<{ style: DrawingLineStyle; dash: string }> = [
  { style: "solid", dash: "" },
  { style: "dashed", dash: "6 4" },
  { style: "dotted", dash: "2 3" },
];

function Divider() {
  return <div className="h-4 border-l border-border mx-0.5" />;
}

function IconButton({
  title,
  active,
  onClick,
  children,
}: {
  title: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        "p-1 rounded hover:bg-secondary",
        active ? "text-primary bg-primary/15" : "text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

function ColorSwatches({ current, onPick }: { current: string; onPick: (color: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      {DRAWING_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          title={c}
          onClick={() => onPick(c)}
          className={cn(
            "h-4 w-4 rounded-full border",
            current === c ? "ring-2 ring-primary border-transparent" : "border-border/60",
          )}
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
  );
}

function WidthButtons({ current, onPick }: { current: number; onPick: (w: number) => void }) {
  return (
    <div className="flex items-center gap-0.5">
      {DRAWING_WIDTHS.map((w) => (
        <button
          key={w}
          type="button"
          title={`${w}px`}
          onClick={() => onPick(w)}
          className={cn(
            "px-1.5 py-1.5 rounded hover:bg-secondary",
            current === w ? "bg-primary/15 text-primary" : "text-muted-foreground",
          )}
        >
          <span className="block w-4 rounded-full bg-current" style={{ height: w }} />
        </button>
      ))}
    </div>
  );
}

function LineStyleButtons({
  current,
  onPick,
}: {
  current: DrawingLineStyle;
  onPick: (s: DrawingLineStyle) => void;
}) {
  return (
    <div className="flex items-center gap-0.5">
      {LINE_STYLES.map(({ style, dash }) => (
        <button
          key={style}
          type="button"
          title={style}
          onClick={() => onPick(style)}
          className={cn(
            "px-1 py-1.5 rounded hover:bg-secondary",
            current === style ? "bg-primary/15 text-primary" : "text-muted-foreground",
          )}
        >
          <svg width="20" height="4" viewBox="0 0 20 4" aria-hidden="true">
            <line
              x1="1"
              y1="2"
              x2="19"
              y2="2"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray={dash || undefined}
            />
          </svg>
        </button>
      ))}
    </div>
  );
}

const STYLE_NAMES: Record<DrawingLineStyle, string> = { solid: "Düz", dashed: "Kesikli", dotted: "Noktalı" };

const hex6 = (color: string) => color.slice(0, 7);
const alphaOf = (color: string) => (color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1);
const withAlpha = (color: string, alpha: number) => (alpha >= 1 ? hex6(color) : hex6(color) + Math.round(alpha * 255).toString(16).padStart(2, "0"));

interface ColorSlot {
  id: string;
  label: string;
  icon: LucideIcon;
  color: string;
  opacity: number;
  onColor: (color: string) => void;
  onOpacity: (opacity: number) => void;
}

/** What can be coloured differs by drawing: its line, its fill, or a position's two zones. */
function colorSlots(d: DrawingLine, patch: (p: Partial<DrawingLine>) => void): ColorSlot[] {
  if (d.type === "position") {
    return [
      { id: "profit", label: "Kâr rengi", icon: PaintBucket, color: d.profitColor ?? "#089981", opacity: d.profitOpacity ?? 0.2, onColor: (profitColor) => patch({ profitColor }), onOpacity: (profitOpacity) => patch({ profitOpacity }) },
      { id: "loss", label: "Zarar rengi", icon: PaintBucket, color: d.lossColor ?? "#f23645", opacity: d.lossOpacity ?? 0.2, onColor: (lossColor) => patch({ lossColor }), onOpacity: (lossOpacity) => patch({ lossOpacity }) },
    ];
  }
  const line: ColorSlot = {
    id: "line",
    label: "Renk",
    icon: d.type === "text" ? Type : Pencil,
    color: hex6(d.color),
    opacity: alphaOf(d.color),
    onColor: (color) => patch({ color: withAlpha(color, alphaOf(d.color)) }),
    onOpacity: (alpha) => patch({ color: withAlpha(d.color, alpha) }),
  };
  if (!FILLABLE.has(d.type)) return [line];
  return [
    line,
    { id: "fill", label: "Dolgu rengi", icon: PaintBucket, color: hex6(d.fillColor ?? d.color), opacity: d.fillOpacity ?? 0.14, onColor: (fillColor) => patch({ fillColor }), onOpacity: (fillOpacity) => patch({ fillOpacity }) },
  ];
}

// On phones: a small bar that floats over the chart and can be dragged out of
// the way. Each colour button wears its colour; the rest hides behind "…".
function PhoneDrawingToolbar({ drawing, onUpdate, onClone, onRemove, onOpenSettings }: DrawingToolbarProps) {
  const patch = (p: Partial<DrawingLine>) => onUpdate({ ...drawing, ...p });
  const drag = useDragOffset();
  const [open, setOpen] = useState("");
  const width = drawing.width ?? 2;
  const style = drawing.lineStyle ?? "solid";
  const button = "flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg";
  const nextWidth = DRAWING_WIDTHS[(DRAWING_WIDTHS.indexOf(width as (typeof DRAWING_WIDTHS)[number]) + 1) % DRAWING_WIDTHS.length]!;
  const nextStyle = LINE_STYLES[(LINE_STYLES.findIndex((s) => s.style === style) + 1) % LINE_STYLES.length]!.style;
  const slots = colorSlots(drawing, patch);
  const active = slots.find((s) => s.id === open);
  const more = [
    { label: drawing.locked ? "Kilidi aç" : "Kilitle", icon: drawing.locked ? Lock : LockOpen, run: () => patch({ locked: !drawing.locked }) },
    ...(drawing.type === "horizontal" || drawing.type === "trendline" ? [{ label: drawing.alertEnabled ? "Alarmı kaldır" : "Fiyat alarmı", icon: Bell, run: () => patch({ alertEnabled: !drawing.alertEnabled }) }] : []),
    { label: "Kopyala", icon: Copy, run: onClone },
    { label: "Ayarlar", icon: Settings2, run: onOpenSettings },
  ];
  return (
    <div lang="tr" style={drag.style} className="absolute left-2 top-12 z-30 flex w-max flex-col items-start">
      <div role="toolbar" aria-label="Seçili çizim" className="flex items-center rounded-xl border border-border bg-card px-0.5 py-0.5 text-foreground shadow-xl">
        <span aria-label="Çubuğu taşı" onPointerDown={drag.onPointerDown} className="flex h-10 w-7 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground/60">
          <GripVertical aria-hidden="true" className="h-4 w-4" />
        </span>
        {slots.map((s) => (
          <button key={s.id} type="button" aria-label={s.label} aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? "" : s.id)} className={cn(button, open === s.id && "bg-secondary")}>
            <s.icon className="h-4 w-4" />
            <span className="mt-0.5 h-1 w-5 rounded-full" style={{ background: s.color }} />
          </button>
        ))}
        {drawing.type !== "position" && drawing.type !== "text" && (
          <>
            <button type="button" aria-label={`Kalınlık ${width}`} onClick={() => patch({ width: nextWidth })} className={button}>
              <span className="text-xs font-semibold tabular-nums">{width}px</span>
            </button>
            <button type="button" aria-label={`Çizgi: ${STYLE_NAMES[style]}`} onClick={() => patch({ lineStyle: nextStyle })} className={button}>
              <svg width="22" height="4" viewBox="0 0 22 4" aria-hidden="true">
                <line x1="1" y1="2" x2="21" y2="2" stroke="currentColor" strokeWidth="2" strokeDasharray={LINE_STYLES.find((s) => s.style === style)?.dash || undefined} />
              </svg>
            </button>
          </>
        )}
        <button type="button" aria-label="Sil" onClick={onRemove} className={button}><Trash2 className="h-4 w-4" /></button>
        <button type="button" aria-label="Diğer" aria-expanded={open === "more"} onClick={() => setOpen(open === "more" ? "" : "more")} className={cn(button, open === "more" && "bg-secondary")}>
          <Ellipsis className="h-4 w-4" />
        </button>
      </div>
      {active && <DrawingColorPanel key={active.id} label={active.label} color={active.color} opacity={active.opacity} onColor={active.onColor} onOpacity={active.onOpacity} />}
      {open === "more" && (
        <div className="mt-1.5 w-44 rounded-xl border border-border bg-card p-1 shadow-2xl">
          {more.map((item) => (
            <button key={item.label} type="button" onClick={() => { setOpen(""); item.run(); }} className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm active:bg-secondary">
              <item.icon className="h-4 w-4 text-muted-foreground" />
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function DrawingFloatingToolbar(props: DrawingToolbarProps) {
  return isPhone() ? <PhoneDrawingToolbar key={props.drawing.id} {...props} /> : <DesktopDrawingToolbar {...props} />;
}

function DesktopDrawingToolbar({
  drawing,
  onUpdate,
  onClone,
  onRemove,
  onOpenSettings,
}: DrawingToolbarProps) {
  const patch = (p: Partial<DrawingLine>) => onUpdate({ ...drawing, ...p });
  return (
    <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 axin-drawbar flex flex-nowrap items-center justify-center gap-1 px-2 py-1 rounded-lg bg-card border border-border shadow-xl [&>*]:shrink-0">
      <ColorSwatches current={drawing.color} onPick={(color) => patch({ color })} />
      <Divider />
      <WidthButtons current={drawing.width ?? 2} onPick={(width) => patch({ width })} />
      <Divider />
      <LineStyleButtons
        current={drawing.lineStyle ?? "solid"}
        onPick={(lineStyle) => patch({ lineStyle })}
      />
      <Divider />
      <IconButton
        title={drawing.locked ? "Unlock" : "Lock"}
        active={drawing.locked}
        onClick={() => patch({ locked: !drawing.locked })}
      >
        {drawing.locked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
      </IconButton>
      {(drawing.type === "horizontal" || drawing.type === "trendline") && (
        <IconButton
          title={drawing.alertEnabled ? "Remove price alert" : "Add price alert"}
          active={drawing.alertEnabled}
          onClick={() => patch({ alertEnabled: !drawing.alertEnabled })}
        >
          <Bell className="h-3.5 w-3.5" />
        </IconButton>
      )}
      <IconButton title="Clone" onClick={onClone}>
        <Copy className="h-3.5 w-3.5" />
      </IconButton>
      <IconButton title="Settings" onClick={onOpenSettings}>
        <Settings2 className="h-3.5 w-3.5" />
      </IconButton>
      <IconButton title="Delete (Del)" onClick={onRemove}>
        <Trash2 className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}

// ── Settings dialog (double-click a drawing or gear button) ──────────────────

export interface DrawingSettingsProps {
  drawing: DrawingLine;
  /** Current chart timeframe — stamped as createdTf when scoping visibility. */
  currentTf: string;
  onUpdate: (d: DrawingLine) => void;
  onRemove: () => void;
  onClose: () => void;
}

function SettingsRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function ExtendToggles({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <SettingsRow label="Uzat">
      <div className="flex items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={drawing.extendLeft ?? false}
            onChange={(e) => patch({ extendLeft: e.target.checked })}
          />
          Sola
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={drawing.extendRight ?? false}
            onChange={(e) => patch({ extendRight: e.target.checked })}
          />
          Sağa
        </label>
      </div>
    </SettingsRow>
  );
}

const FILLABLE = new Set(["rectangle", "ellipse", "triangle", "channel"]);

function FillControls({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <SettingsRow label="Dolgu">
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={hex6(drawing.fillColor ?? drawing.color)}
          onChange={(e) => patch({ fillColor: e.target.value })}
          className="h-6 w-8 cursor-pointer bg-transparent border-0 p-0"
        />
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={drawing.fillOpacity ?? 0.14}
          onChange={(e) => patch({ fillOpacity: Number.parseFloat(e.target.value) })}
          className="w-20"
        />
      </div>
    </SettingsRow>
  );
}

function ArrowheadToggles({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <SettingsRow label="Oklar">
      <div className="flex items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={drawing.arrowStart ?? false}
            onChange={(e) => patch({ arrowStart: e.target.checked })}
          />
          Başta
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={drawing.arrowEnd ?? false}
            onChange={(e) => patch({ arrowEnd: e.target.checked })}
          />
          Sonda
        </label>
      </div>
    </SettingsRow>
  );
}

// Comma-separated custom fibonacci levels (commits on blur).
function FibLevelsRow({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  const defaults = drawing.type === "fibextension" ? FIB_EXT_LEVELS : FIB_LEVELS;
  const current = drawing.fibLevels ?? [...defaults];
  return (
    <SettingsRow label="Seviyeler">
      <input
        type="text"
        defaultValue={current.join(", ")}
        onBlur={(e) => {
          const levels = e.target.value
            .split(",")
            .map((s) => Number.parseFloat(s.trim()))
            .filter((n) => Number.isFinite(n));
          if (levels.length > 0) patch({ fibLevels: levels });
        }}
        className="bg-secondary text-xs rounded px-1.5 py-1 border border-border w-36"
      />
    </SettingsRow>
  );
}

function NumRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  return (
    <SettingsRow label={label}>
      <input
        type="number"
        step="any"
        value={value != null && Number.isFinite(value) ? Number(value.toPrecision(8)) : ""}
        onChange={(e) => {
          const v = Number.parseFloat(e.target.value);
          if (Number.isFinite(v)) onChange(v);
        }}
        className="bg-secondary text-xs rounded px-1.5 py-1 border border-border w-28 text-right"
      />
    </SettingsRow>
  );
}

// Precise numeric coordinate entry (TradingView "Coordinates" tab).
function CoordinateInputs({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  const isPos = drawing.type === "position";
  return (
    <>
      <NumRow
        label={isPos ? "Giriş" : "Fiyat"}
        value={drawing.price}
        onChange={(price) => patch({ price })}
      />
      {drawing.price2 != null && !isPos && (
        <NumRow label="Fiyat 2" value={drawing.price2} onChange={(price2) => patch({ price2 })} />
      )}
      {isPos && (
        <NumRow
          label="Zarar durdur"
          value={drawing.stopPrice}
          onChange={(stopPrice) => patch({ stopPrice })}
        />
      )}
      {isPos && (
        <NumRow
          label="Hedef"
          value={drawing.targetPrice}
          onChange={(targetPrice) => patch({ targetPrice })}
        />
      )}
      {isPos && (
        <NumRow
          label="Risk %"
          value={drawing.riskPct ?? 1}
          onChange={(riskPct) => patch({ riskPct })}
        />
      )}
    </>
  );
}

const FONT_SIZES = [8, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48];

function TextFormatBar({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  const toggle =
    "h-7 w-7 rounded border border-border flex items-center justify-center text-sm hover:bg-secondary";
  const on = "bg-primary/20 text-primary border-primary/40";
  return (
    <div className="flex items-center gap-1.5">
      <input
        type="color"
        value={hex6(drawing.color)}
        onChange={(e) => patch({ color: e.target.value })}
        title="Yazı rengi"
        className="h-7 w-9 cursor-pointer rounded bg-transparent border border-border p-0.5"
      />
      <select
        value={drawing.fontSize ?? 14}
        onChange={(e) => patch({ fontSize: Number.parseInt(e.target.value, 10) })}
        className="h-7 rounded border border-border bg-secondary px-1.5 text-xs"
        title="Yazı boyutu"
      >
        {FONT_SIZES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <button
        type="button"
        title="Bold"
        onClick={() => patch({ bold: !drawing.bold })}
        className={cn(toggle, "font-bold", drawing.bold && on)}
      >
        B
      </button>
      <button
        type="button"
        title="Italic"
        onClick={() => patch({ italic: !drawing.italic })}
        className={cn(toggle, "italic font-serif", drawing.italic && on)}
      >
        I
      </button>
    </div>
  );
}

function TextToggleRow({
  label,
  enabled,
  color,
  fallback,
  onToggle,
  onColor,
}: {
  label: string;
  enabled: boolean;
  color: string;
  fallback: string;
  onToggle: (v: boolean) => void;
  onColor: (c: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex flex-1 items-center gap-2 text-xs cursor-pointer">
        <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
        {label}
      </label>
      <input
        type="color"
        value={color || fallback}
        onChange={(e) => onColor(e.target.value)}
        className="h-6 w-8 cursor-pointer rounded bg-transparent border border-border p-0.5"
      />
    </div>
  );
}

// TradingView-style text editor: large multi-line input plus rich styling.
function TextSettings({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <div className="space-y-2.5">
      <TextFormatBar drawing={drawing} patch={patch} />
      <textarea
        value={drawing.text ?? ""}
        onChange={(e) => patch({ text: e.target.value })}
        placeholder="Yazı"
        rows={5}
        style={{
          fontWeight: drawing.bold ? 700 : 400,
          fontStyle: drawing.italic ? "italic" : "normal",
        }}
        className="min-h-[120px] w-full resize-y rounded-md border border-border bg-secondary px-2.5 py-2 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-primary/40"
      />
      <TextToggleRow
        label="Arka plan"
        enabled={Boolean(drawing.textBg)}
        color={drawing.textBgColor ?? ""}
        fallback="#1e222d"
        onToggle={(textBg) => patch({ textBg })}
        onColor={(textBgColor) => patch({ textBgColor, textBg: true })}
      />
      <TextToggleRow
        label="Çerçeve"
        enabled={Boolean(drawing.textBorder)}
        color={drawing.textBorderColor ?? ""}
        fallback={hex6(drawing.color)}
        onToggle={(textBorder) => patch({ textBorder })}
        onColor={(textBorderColor) => patch({ textBorderColor, textBorder: true })}
      />
    </div>
  );
}

// Line/shape style controls (everything except text drawings).
function LineStyleSection({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <>
      <SettingsRow label="Renk">
        <input
          type="color"
          value={hex6(drawing.color)}
          onChange={(e) => patch({ color: e.target.value })}
          className="h-6 w-10 cursor-pointer bg-transparent border-0 p-0"
        />
      </SettingsRow>
      <SettingsRow label="Kalınlık">
        <WidthButtons current={drawing.width ?? 2} onPick={(width) => patch({ width })} />
      </SettingsRow>
      <SettingsRow label="Çizgi">
        <LineStyleButtons
          current={drawing.lineStyle ?? "solid"}
          onPick={(lineStyle) => patch({ lineStyle })}
        />
      </SettingsRow>
      {drawing.type === "trendline" && <ExtendToggles drawing={drawing} patch={patch} />}
      {(drawing.type === "trendline" || drawing.type === "arrow") && (
        <ArrowheadToggles drawing={drawing} patch={patch} />
      )}
      {FILLABLE.has(drawing.type) && <FillControls drawing={drawing} patch={patch} />}
      {(drawing.type === "fibonacci" || drawing.type === "fibextension") && (
        <FibLevelsRow drawing={drawing} patch={patch} />
      )}
    </>
  );
}

// Save the drawing's look as the per-type default (new drawings inherit it) or
// as a named template that can be re-applied to any drawing.
function StyleTools({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  const [templates, setTemplates] = useState<DrawingTemplate[]>(() => getTemplates());
  const btn = "px-2 py-1 rounded text-xs bg-secondary hover:bg-secondary/70";
  return (
    <div className="space-y-2 pt-1 border-t border-border/60">
      <div className="flex items-center gap-2">
        <button type="button" className={btn} onClick={() => setTypeDefault(drawing.type, drawing)}>
          Varsayılan yap
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => {
            const name = window.prompt("Şablon adı")?.trim();
            if (name) {
              saveTemplate(name, drawing);
              setTemplates(getTemplates());
            }
          }}
        >
          Şablon kaydet
        </button>
      </div>
      {templates.length > 0 && (
        <SettingsRow label="Şablon">
          <select
            value=""
            onChange={(e) => {
              const t = templates.find((x) => x.name === e.target.value);
              if (t) patch(t.style);
            }}
            className="bg-secondary text-xs rounded px-1.5 py-1 border border-border"
          >
            <option value="">Uygula…</option>
            {templates.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
        </SettingsRow>
      )}
    </div>
  );
}

const TYPE_NAMES: Record<string, string> = {
  trendline: "Çizgi", horizontal: "Yatay çizgi", vertical: "Dikey çizgi", channel: "Kanal", fibonacci: "Fib düzeltme", fibextension: "Fib uzatma",
  rectangle: "Dikdörtgen", ellipse: "Elips", triangle: "Üçgen", arrow: "Ok", position: "Pozisyon", text: "Yazı",
};

export function DrawingSettingsDialog({
  drawing,
  currentTf,
  onUpdate,
  onRemove,
  onClose,
}: DrawingSettingsProps) {
  const patch = (p: Partial<DrawingLine>) => onUpdate({ ...drawing, ...p });
  const drag = useDragOffset();
  const isText = drawing.type === "text";
  return (
    <div lang="tr" className="absolute inset-0 z-30 flex items-center justify-center bg-black/40">
      <div
        className={cn(
          "max-h-full overflow-y-auto rounded-lg bg-card border border-border shadow-2xl p-3 space-y-3",
          isText ? "w-80" : "w-64",
        )}
        style={drag.style}
      >
        <div
          onPointerDown={drag.onPointerDown}
          className="flex cursor-grab select-none items-center justify-between active:cursor-grabbing"
        >
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <GripVertical className="h-3.5 w-3.5 text-muted-foreground/60" />
            {TYPE_NAMES[drawing.type] ?? "Çizim"} ayarları
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-secondary text-muted-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {isText ? (
          <TextSettings drawing={drawing} patch={patch} />
        ) : (
          <LineStyleSection drawing={drawing} patch={patch} />
        )}

        <div className="pt-1 border-t border-border/60" />
        <CoordinateInputs drawing={drawing} patch={patch} />

        <SettingsRow label="Görünürlük">
          <select
            value={drawing.visibility === "tf" ? "tf" : "all"}
            onChange={(e) =>
              patch(
                e.target.value === "tf"
                  ? { visibility: "tf", createdTf: drawing.createdTf ?? currentTf }
                  : { visibility: "all" },
              )
            }
            className="bg-secondary text-xs rounded px-1.5 py-1 border border-border"
          >
            <option value="all">Tümü</option>
            <option value="tf">Sadece {drawing.createdTf ?? currentTf}</option>
          </select>
        </SettingsRow>

        <StyleTools drawing={drawing} patch={patch} />

        <div className="flex items-center justify-between pt-1 border-t border-border">
          <button
            type="button"
            onClick={() => {
              onRemove();
              onClose();
            }}
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-[#f6465d] hover:bg-[#f6465d]/10"
          >
            <Trash2 className="h-3 w-3" />
            Sil
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded text-xs bg-primary text-primary-foreground hover:opacity-90"
          >
            Tamam
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Right-click context menu ─────────────────────────────────────────────────

export interface DrawingContextMenuProps {
  drawing: DrawingLine;
  x: number;
  y: number;
  onClose: () => void;
  onSettings: () => void;
  onDuplicate: () => void;
  onReorder: (dir: "front" | "back") => void;
  onToggleLock: () => void;
  onToggleAlert: () => void;
  onRemove: () => void;
}

function MenuItem({
  icon: Icon,
  label,
  danger,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-secondary text-left",
        danger ? "text-[#f6465d]" : "text-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

export function DrawingContextMenu({
  drawing,
  x,
  y,
  onClose,
  onSettings,
  onDuplicate,
  onReorder,
  onToggleLock,
  onToggleAlert,
  onRemove,
}: DrawingContextMenuProps) {
  const canAlert = drawing.type === "horizontal" || drawing.type === "trendline";
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };
  return (
    <>
      <button
        type="button"
        aria-label="Close menu"
        className="fixed inset-0 z-40 cursor-default"
        onClick={onClose}
      />
      <div
        className="fixed z-40 w-44 rounded-md bg-card border border-border shadow-2xl py-1"
        style={{ left: x, top: y }}
      >
        <MenuItem icon={Settings2} label="Settings" onClick={act(onSettings)} />
        <MenuItem icon={Copy} label="Duplicate" onClick={act(onDuplicate)} />
        <MenuItem
          icon={ChevronsUp}
          label="Bring to front"
          onClick={act(() => onReorder("front"))}
        />
        <MenuItem icon={ChevronsDown} label="Send to back" onClick={act(() => onReorder("back"))} />
        <MenuItem
          icon={drawing.locked ? LockOpen : Lock}
          label={drawing.locked ? "Unlock" : "Lock"}
          onClick={act(onToggleLock)}
        />
        {canAlert && (
          <MenuItem
            icon={Bell}
            label={drawing.alertEnabled ? "Remove alert" : "Add alert"}
            onClick={act(onToggleAlert)}
          />
        )}
        <div className="my-1 border-t border-border/60" />
        <MenuItem icon={Trash2} label="Delete" danger onClick={act(onRemove)} />
      </div>
    </>
  );
}
