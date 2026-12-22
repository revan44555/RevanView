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
    <div className="grid shrink-0 grid-cols-2 gap-2 p-3">
      {[["Özkaynak", formatCurrency(equity), ""], ["Açık K/Z", pnl, tone]].map(([label, value, color]) => (
        <div key={label} className="rounded-xl bg-secondary px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
          <div className={cn("font-mono text-base font-medium tabular-nums", color)}>{value}</div>
        </div>
      ))}
    </div>
  );
}
