import { useEffect, useRef } from "react";

/** Lets the phone toolbar drive panels whose state lives inside the chart. */
export type ChartCommand = "draw-toggle" | "settings" | "object-tree" | "screenshot";

export const sendChartCommand = (command: ChartCommand) => window.dispatchEvent(new CustomEvent(`rv:${command}`));

export function useChartCommand(command: ChartCommand, handler: () => void) {
  const latest = useRef(handler);
  useEffect(() => { latest.current = handler; });
  useEffect(() => {
    const run = () => latest.current();
    window.addEventListener(`rv:${command}`, run);
    return () => window.removeEventListener(`rv:${command}`, run);
  }, [command]);
}
