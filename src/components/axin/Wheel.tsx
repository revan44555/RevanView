import { useRef, useState } from "react";
import { cn } from "../../lib/utils.ts";

const STEP_PX = 28;
const SHOWN = 2;

/**
 * Swipe up or down on the wrapped button to run through `items`, as on
 * TradingView's bottom bar; a plain tap still reaches the button.
 */
export function Wheel({ items, value, onPick, render, className, children }: {
  items: string[];
  value: string;
  onPick: (item: string) => void;
  render: (item: string) => React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const drag = useRef<{ y: number; from: number; index: number; moved: boolean } | null>(null);
  const swiped = useRef(false);
  // Fixed, because the toolbar scrolls sideways and would clip the list.
  const [at, setAt] = useState({ left: 0, bottom: 0 });

  const end = (commit: boolean) => {
    const d = drag.current;
    drag.current = null;
    setIndex(null);
    if (commit && d?.moved && items[d.index] && items[d.index] !== value) onPick(items[d.index]!);
  };

  return (
    <div
      data-wheel=""
      className={cn("touch-pan-x select-none", className)}
      onPointerDown={(e) => {
        swiped.current = false;
        const from = Math.max(0, items.indexOf(value));
        const box = e.currentTarget.getBoundingClientRect();
        setAt({ left: box.left, bottom: window.innerHeight - box.top + 4 });
        drag.current = { y: e.clientY, from, index: from, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = d.y - e.clientY;
        if (!d.moved) {
          if (Math.abs(dy) < 10) return;
          d.moved = swiped.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        d.index = Math.min(items.length - 1, Math.max(0, d.from + Math.round(dy / STEP_PX)));
        setIndex(d.index);
      }}
      onPointerUp={() => end(true)}
      onPointerCancel={() => end(false)}
      onClickCapture={(e) => {
        if (!swiped.current) return;
        swiped.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {index !== null && (
        <ul role="listbox" style={at} className="fixed z-50 min-w-24 overflow-hidden rounded-xl border border-border bg-card py-1 shadow-xl">
          {Array.from({ length: SHOWN * 2 + 1 }, (_, i) => index - SHOWN + i).map((i) => (
            <li key={i} role="option" aria-selected={i === index} className={cn("flex h-8 items-center gap-1.5 whitespace-nowrap px-3 text-sm", i === index ? "bg-secondary font-bold" : "text-muted-foreground")}>
              {items[i] !== undefined && render(items[i]!)}
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}
