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
