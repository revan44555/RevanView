import type { SVGProps } from "react";
import type { LucideIcon } from "lucide-react";

const GAIN = "#089981";
const LOSS = "#f23645";

/**
 * Long and short tool icons: the tool in miniature, a large target zone, a thin
 * stop zone, the entry line between them and the move being traded.
 */
function positionIcon(long: boolean): LucideIcon {
  function Icon({ className, ...props }: SVGProps<SVGSVGElement>) {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className} {...props}>
        {/* Short is the long icon upside down, so the two always match. */}
        <g transform={long ? undefined : "matrix(1 0 0 -1 0 24)"}>
          <path d="M2.5 15V5.5a3 3 0 0 1 3-3h13a3 3 0 0 1 3 3V15Z" fill={long ? GAIN : LOSS} fillOpacity="0.24" />
          <path d="M2.5 15h19v3.5a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3Z" fill={long ? LOSS : GAIN} fillOpacity="0.55" />
          <path d="M6 11.8l4-3.6 2.8 2.2 4.6-4.6M13.6 5.5h4.1v4.1" stroke={long ? GAIN : LOSS} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M2.5 15h19" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="4" cy="15" r="2" fill="currentColor" />
        </g>
      </svg>
    );
  }
  return Icon as unknown as LucideIcon;
}

export const LongPositionIcon = positionIcon(true);
export const ShortPositionIcon = positionIcon(false);

/** Fibonacci tools: the levels with the swing they are measured from. */
function fibIcon(extension: boolean): LucideIcon {
  function Icon({ className, strokeWidth = 1.6, ...props }: SVGProps<SVGSVGElement>) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} {...props}>
        <path d="M3 3.5h18M3 20.5h18" />
        <path d="M3 9h18" stroke={LOSS} />
        <path d="M3 14.5h18" stroke={GAIN} />
        <path d={extension ? "M4 19l5-10 4 6 6.5-10.5" : "M5 19.5L19 4.5"} strokeDasharray={extension ? undefined : "2.5 2.5"} />
        <circle cx={extension ? 4 : 5} cy={extension ? 19 : 19.5} r="1.6" fill="currentColor" />
        <circle cx={extension ? 19.5 : 19} cy={4.5} r="1.6" fill="currentColor" />
      </svg>
    );
  }
  return Icon as unknown as LucideIcon;
}

export const FibRetracementIcon = fibIcon(false);
export const FibExtensionIcon = fibIcon(true);
