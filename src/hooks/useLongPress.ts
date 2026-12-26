import { useMemo, useRef } from "react";

const HOLD_MS = 450;
const SLOP_PX = 8;

/** Press and hold (or right-click) on an item; a scroll cancels it. */
export function useLongPress(onHold: (key: string, box: DOMRect) => void) {
  const timer = useRef(0);
  const start = useRef({ x: 0, y: 0 });
  const fired = useRef(false);
  return useMemo(() => {
    const cancel = () => window.clearTimeout(timer.current);
    const fire = (key: string, box: DOMRect) => {
      cancel();
      fired.current = true;
      onHold(key, box);
    };
    return {
      /** True for the click that ends a hold, which must do nothing else. */
      held: () => fired.current,
      bind: (key: string) => ({
        onPointerDown: (e: React.PointerEvent) => {
          cancel();
          fired.current = false;
          start.current = { x: e.clientX, y: e.clientY };
          const box = e.currentTarget.getBoundingClientRect();
          timer.current = window.setTimeout(() => fire(key, box), HOLD_MS);
        },
        onPointerMove: (e: React.PointerEvent) => {
          if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > SLOP_PX) cancel();
        },
        onPointerUp: cancel,
        onPointerLeave: cancel,
        onPointerCancel: cancel,
        onContextMenu: (e: React.MouseEvent) => {
          e.preventDefault();
          fire(key, e.currentTarget.getBoundingClientRect());
        },
      }),
    };
  }, [onHold]);
}
