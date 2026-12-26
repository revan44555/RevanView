import {
  ArrowRight,
  Diff,
  Circle,
  Equal,
  EyeOff,
  GripVertical,
  Layers,
  type LucideIcon,
  Minus,
  MousePointer2,
  MoveUpRight,
  MoveVertical,
  PenTool,
  Ruler,
  Spline,
  Square,
  Star,
  TrendingUp,
  Triangle,
  Type,
  X,
  GripHorizontal,
} from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useDragOffset } from "../../hooks/useDragOffset.ts";
import { useChartCommand } from "../../lib/chart-events.ts";
import { cn } from "../../lib/utils.ts";
import { safeStorage } from "../../lib/safe-storage.ts";
import type { DrawingTool } from "./constants.ts";
import { FibExtensionIcon, FibRetracementIcon, LongPositionIcon, ShortPositionIcon } from "./PositionIcons.tsx";
import { isPhone } from "./drawingStyles.ts";

const FAVORITES_KEY = "rv-draw-favorites";
const ALL_TOOLS = () => GROUPS.flatMap((g) => g.tools);

interface ToolMeta {
  tool: DrawingTool;
  icon: LucideIcon;
  label: string;
}

interface ToolGroup {
  id: string;
  icon: LucideIcon;
  label: string;
  /** Name on the phone panel's tab, when the full one is too long. */
  short?: string;
  tools: ToolMeta[];
}

// TradingView-style left rail: tools grouped behind a flyout per category.
const GROUPS: ToolGroup[] = [
  {
    id: "lines",
    icon: TrendingUp,
    label: "Çizgiler",
    tools: [
      { tool: "trendline", icon: TrendingUp, label: "Trend çizgisi" },
      { tool: "ray", icon: MoveUpRight, label: "Işın" },
      { tool: "extended", icon: Spline, label: "Uzatılmış çizgi" },
      { tool: "horizontal", icon: Minus, label: "Yatay çizgi" },
      { tool: "vertical", icon: MoveVertical, label: "Dikey çizgi" },
      { tool: "channel", icon: Equal, label: "Paralel kanal" },
    ],
  },
  {
    id: "fib",
    icon: Layers,
    label: "Fibonacci",
    tools: [
      { tool: "fibonacci", icon: FibRetracementIcon, label: "Fib düzeltme" },
      { tool: "fibextension", icon: FibExtensionIcon, label: "Fib uzatma" },
    ],
  },
  {
    id: "shapes",
    icon: Square,
    label: "Şekiller",
    tools: [
      { tool: "rectangle", icon: Square, label: "Dikdörtgen (kare)" },
      { tool: "ellipse", icon: Circle, label: "Elips" },
      { tool: "triangle", icon: Triangle, label: "Üçgen" },
      { tool: "arrow", icon: ArrowRight, label: "Ok" },
    ],
  },
  {
    id: "trade",
    icon: Diff,
    label: "Long / Short ve ölçüm",
    short: "İşlem",
    tools: [
      { tool: "long-position", icon: LongPositionIcon, label: "Long pozisyon" },
      { tool: "short-position", icon: ShortPositionIcon, label: "Short pozisyon" },
      { tool: "measure", icon: Ruler, label: "Ölçüm cetveli" },
    ],
  },
  { id: "text", icon: Type, label: "Yazı", tools: [{ tool: "text", icon: Type, label: "Yazı" }] },
];

function RailButton({
  icon: Icon,
  title,
  active,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        "h-10 w-10 md:h-auto md:w-auto p-2.5 md:p-1.5 rounded hover:bg-secondary",
        active ? "bg-primary/20 text-primary" : "text-muted-foreground",
      )}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

function RailGroup({
  group,
  activeTool,
  open,
  onToggle,
  onSelect,
}: {
  group: ToolGroup;
  activeTool: DrawingTool;
  open: boolean;
  onToggle: () => void;
  onSelect: (t: DrawingTool) => void;
}) {
  const activeMeta = group.tools.find((t) => t.tool === activeTool);
  const Icon = activeMeta?.icon ?? group.icon;
  return (
    <div className="relative">
      <RailButton icon={Icon} title={group.label} active={Boolean(activeMeta)} onClick={onToggle} />
      {open && (
        <div className="absolute left-full top-0 ml-1 z-30 min-w-[180px] rounded-md bg-card border border-border shadow-xl py-1">
          {group.tools.map((t) => (
            <button
              key={t.tool}
              type="button"
              onClick={() => onSelect(t.tool)}
              className={cn(
                "w-full min-h-11 md:min-h-0 flex items-center gap-2.5 px-3 py-2 md:py-1.5 text-sm hover:bg-secondary text-left",
                activeTool === t.tool && "bg-secondary text-primary",
              )}
            >
              <t.icon className="h-3.5 w-3.5 shrink-0" />
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Phone version: a full panel behind the pencil button, and a small rail at the
 * left edge that holds only the tools the user starred.
 */
/** Drag by a handle, keeping the whole panel inside what it floats over. */
function useDragWithin() {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const start = useRef<{ x: number; y: number; minX: number; maxX: number; minY: number; maxY: number; base: { x: number; y: number } } | null>(null);
  const handle = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const panel = e.currentTarget.parentElement;
      const area = panel?.offsetParent;
      if (!panel || !area) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = panel.getBoundingClientRect();
      const a = area.getBoundingClientRect();
      start.current = { x: e.clientX, y: e.clientY, base: offset, minX: a.left - p.left, maxX: a.right - p.right, minY: a.top - p.top, maxY: a.bottom - p.bottom };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s) return;
      const dx = Math.min(s.maxX, Math.max(s.minX, e.clientX - s.x));
      const dy = Math.min(s.maxY, Math.max(s.minY, e.clientY - s.y));
      setOffset({ x: s.base.x + dx, y: s.base.y + dy });
    },
    onPointerUp: () => {
      start.current = null;
    },
    onPointerCancel: () => {
      start.current = null;
    },
  };
  return { style: { transform: `translate(${offset.x}px, ${offset.y}px)` }, handle };
}

function PhoneDrawingTools({
  drawingTool,
  onDrawingTool,
}: {
  drawingTool: DrawingTool;
  onDrawingTool: (t: DrawingTool) => void;
}) {
  const [open, setOpen] = useState(false);
  const [favorites, setFavorites] = useState<DrawingTool[]>(() => {
    const saved = safeStorage.getJSON<DrawingTool[]>(FAVORITES_KEY, []);
    return Array.isArray(saved) ? saved : [];
  });
  // Opens on the starred tools; with none yet, on the lines.
  const [tab, setTab] = useState(() => (favorites.length > 0 ? "favorites" : "lines"));
  useChartCommand("draw-toggle", () => setOpen((v) => !v));
  const rail = useDragWithin();

  const toggleFavorite = (tool: DrawingTool) => {
    const next = favorites.includes(tool) ? favorites.filter((t) => t !== tool) : [...favorites, tool];
    setFavorites(next);
    safeStorage.setJSON(FAVORITES_KEY, next);
  };
  const starred = ALL_TOOLS().filter((t) => favorites.includes(t.tool));
  const active = ALL_TOOLS().find((t) => t.tool === drawingTool);

  return (
    <div lang="tr" className="contents">
      {starred.length > 0 && !open && (
        <div aria-label="Favori çizim araçları" role="toolbar" style={rail.style} className="rv-minirail absolute left-0 top-[30%] z-20 flex max-h-[65%] flex-col items-center rounded-md border border-border bg-card/90 py-0.5">
          <span aria-label="Favorileri taşı" {...rail.handle} className="flex h-5 w-7 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground/60">
            <GripHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
          </span>
          <div className="no-scrollbar flex min-h-0 flex-col overflow-y-auto">
            {starred.map((t) => (
              <button
                key={t.tool}
                type="button"
                aria-label={t.label}
                aria-pressed={drawingTool === t.tool}
                onClick={() => onDrawingTool(drawingTool === t.tool ? "none" : t.tool)}
                className={cn("flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded", drawingTool === t.tool ? "bg-primary/20 text-primary" : "text-muted-foreground")}
              >
                <t.icon className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>
      )}

      {active && !open && (
        <div className="absolute inset-x-2 bottom-9 z-20 flex items-center gap-2 rounded-lg border border-border bg-card/95 py-1 pl-3 pr-1 text-[11px]">
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block font-semibold">{active.label}</span>
            <span className="block text-muted-foreground">Sürükle: imleci taşı · Dokun: noktayı koy</span>
          </span>
          <button type="button" aria-label="Çizimi iptal et" onClick={() => onDrawingTool("none")} className="flex h-10 w-10 items-center justify-center rounded text-muted-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {open && (
        <div role="dialog" aria-label="Çizim araçları" className="absolute inset-0 z-40 flex flex-col bg-background">
          <div className="flex shrink-0 items-center justify-between border-b border-border py-1 pl-3 pr-1">
            <h2 className="text-sm font-semibold">Çizim araçları</h2>
            <button type="button" aria-label="Kapat" onClick={() => setOpen(false)} className="flex h-11 w-11 items-center justify-center rounded">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div role="tablist" className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto px-3 py-2">
            {[{ id: "favorites", label: "Favoriler" }, ...GROUPS.map((g) => ({ id: g.id, label: g.short ?? g.label }))].map((g) => (
              <button key={g.id} type="button" role="tab" aria-selected={tab === g.id} onClick={() => setTab(g.id)} className={cn("h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold", tab === g.id ? "bg-foreground text-background" : "bg-secondary text-muted-foreground")}>
                {g.label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pb-3">
            {tab === "favorites" && starred.length === 0 && (
              <p className="px-6 pt-10 text-center text-xs text-muted-foreground">Bir aracın yıldızına dokun, burada görünsün.</p>
            )}
            {(tab === "favorites" ? [{ id: "favorites", label: "Favoriler", tools: starred }] : GROUPS.filter((g) => g.id === tab)).map((g) => (
              <section key={g.id} className="px-3">
                <h3 className="pb-2 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{g.label}</h3>
                <div className="grid grid-cols-3 gap-2">
                  {g.tools.map((t) => {
                    const isFavorite = favorites.includes(t.tool);
                    return (
                      <div key={t.tool} className={cn("relative rounded-xl border bg-card", drawingTool === t.tool ? "border-primary text-primary" : "border-border")}>
                        <button
                          type="button"
                          onClick={() => {
                            onDrawingTool(t.tool);
                            setOpen(false);
                          }}
                          className="flex h-[5.25rem] w-full flex-col items-center justify-end gap-2 rounded-xl px-1 pb-2 text-center text-[11px] leading-tight active:bg-secondary"
                        >
                          <t.icon className="h-7 w-7 shrink-0" strokeWidth={1.6} />
                          <span className="flex h-7 items-center">{t.label}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`${t.label}: favori`}
                          aria-pressed={isFavorite}
                          onClick={() => toggleFavorite(t.tool)}
                          className={cn("absolute right-0 top-0 flex h-8 w-8 items-center justify-center", isFavorite ? "text-amber-400" : "text-muted-foreground/40")}
                        >
                          <Star className={cn("h-3.5 w-3.5", isFavorite && "fill-current")} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function DrawingToolRail(props: {
  drawingTool: DrawingTool;
  onDrawingTool: (t: DrawingTool) => void;
}) {
  const [phone] = useState(isPhone);
  return phone ? <PhoneDrawingTools {...props} /> : <DesktopDrawingToolRail {...props} />;
}

function DesktopDrawingToolRail({
  drawingTool,
  onDrawingTool,
}: {
  drawingTool: DrawingTool;
  onDrawingTool: (t: DrawingTool) => void;
}) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useDragOffset();

  useEffect(() => {
    if (!openGroup) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpenGroup(null);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [openGroup]);

  useChartCommand("draw-toggle", () => {
    setOpenGroup(null);
    setHidden((v) => !v);
  });

  const select = (t: DrawingTool) => {
    onDrawingTool(drawingTool === t ? "none" : t);
    setOpenGroup(null);
  };

  const hide = () => {
    setOpenGroup(null);
    setHidden(true);
  };

  // Collapsed: a small restorable button where the rail was last positioned.
  if (hidden) {
    return (
      <button
        type="button"
        title="Show drawing tools"
        onClick={() => setHidden(false)}
        style={drag.style}
        className="absolute left-1 top-1 z-20 rounded-md border border-border bg-card/90 p-1.5 text-muted-foreground backdrop-blur-sm hover:text-primary"
      >
        <PenTool className="h-4 w-4" />
      </button>
    );
  }

  return (
    <div
      ref={ref}
      style={drag.style}
      className="absolute left-1 top-1 z-20 flex flex-col items-center gap-1 md:gap-0.5 rounded-md bg-card/90 border border-border p-1 md:p-0.5 backdrop-blur-sm"
    >
      <div
        onPointerDown={drag.onPointerDown}
        title="Drag to move"
        className="flex w-full cursor-move justify-center py-0.5 text-muted-foreground/50 hover:text-muted-foreground"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </div>
      <RailButton
        icon={MousePointer2}
        title="Cursor"
        active={drawingTool === "none"}
        onClick={() => {
          onDrawingTool("none");
          setOpenGroup(null);
        }}
      />
      {GROUPS.map((g) => (
        <RailGroup
          key={g.id}
          group={g}
          activeTool={drawingTool}
          open={openGroup === g.id}
          onToggle={() => setOpenGroup((o) => (o === g.id ? null : g.id))}
          onSelect={select}
        />
      ))}
      <div className="my-0.5 w-full border-t border-border/50" />
      <RailButton icon={EyeOff} title="Hide toolbar" onClick={hide} />
    </div>
  );
}
