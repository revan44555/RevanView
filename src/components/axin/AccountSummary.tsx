import { useTerminal } from "../../terminal/use-terminal.ts";
import { formatCurrency, cn } from "../../lib/utils.ts";
import { demoAccounts, useAccountPanel } from "./account-panel.ts";

/** Balance and open P&L. Lives with the positions; with demo accounts it opens their panel. */
export function AccountSummary({ compact = false }: { compact?: boolean }) {
  const { account, positionPnl } = useTerminal();
  const show = useAccountPanel((s) => s.show);
  const switchable = Boolean(demoAccounts());
  const balance = account?.balance ?? 0;
  const pnl = `${positionPnl >= 0 ? "+" : "-"}${formatCurrency(Math.abs(positionPnl))}`;
  const tone = positionPnl >= 0 ? "text-buy" : "text-sell";

  if (switchable && !account) {
    return (
      <button type="button" lang="tr" onClick={() => show("new")} className={cn("shrink-0 rounded-md font-semibold text-primary", compact ? "px-2 text-[11px]" : "min-h-11 px-3 text-left text-sm")}>
        Demo hesap aç
      </button>
    );
  }
  const body = compact ? (
    <>
      Bakiye <span className="text-foreground">{formatCurrency(balance)}</span> <span className={tone}>{pnl}</span>
    </>
  ) : (
    [["Bakiye", formatCurrency(balance), ""], ["Açık K/Z", pnl, tone]].map(([label, value, color]) => (
      <span key={label} className="block text-left">
        <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
        <span className={cn("block font-mono text-sm font-medium tabular-nums", color)}>{value}</span>
      </span>
    ))
  );
  const className = compact
    ? "whitespace-nowrap px-2 font-mono text-[11px] tabular-nums text-muted-foreground"
    : "flex shrink-0 gap-4 px-3 py-2";
  if (!switchable) return <div className={className}>{body}</div>;
  return (
    <button type="button" lang="tr" aria-haspopup="dialog" title="Hesap detayları" onClick={() => show("details")} className={cn(className, "rounded-md hover:bg-secondary")}>
      {body}
    </button>
  );
}
