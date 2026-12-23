import { useTerminal } from "../../terminal/use-terminal.ts";
import { formatCurrency, cn } from "../../lib/utils.ts";

/** Equity and open P&L. Lives with the positions instead of a permanent top bar. */
export function AccountSummary({ compact = false }: { compact?: boolean }) {
  const { account, positionPnl } = useTerminal();
  const equity = account?.equity ?? account?.balance ?? 0;
  const pnl = `${positionPnl >= 0 ? "+" : "-"}${formatCurrency(Math.abs(positionPnl))}`;
  const tone = positionPnl >= 0 ? "text-buy" : "text-sell";
  if (compact) {
    return (
      <span className="whitespace-nowrap px-2 font-mono text-[11px] tabular-nums text-muted-foreground">
        Özkaynak <span className="text-foreground">{formatCurrency(equity)}</span> <span className={tone}>{pnl}</span>
      </span>
    );
  }
  return (
    <div className="flex shrink-0 gap-4 px-3 py-2">
      {[["Özkaynak", formatCurrency(equity), ""], ["Açık K/Z", pnl, tone]].map(([label, value, color]) => (
        <div key={label}>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
          <div className={cn("font-mono text-sm font-medium tabular-nums", color)}>{value}</div>
        </div>
      ))}
    </div>
  );
}
