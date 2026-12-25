import { useState } from "react";
import { formatNumber, priceDecimals, formatCurrency, formatDate, cn, pnlClass } from "../../lib/utils.ts";

interface PositionRow {
  id: string;
  symbolName: string;
  side: "LONG" | "SHORT" | string;
  quantity: number;
  entryPrice: number;
  currentPrice?: number | null;
  unrealizedPnl: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  openedAt: string | Date;
  /** Exchange-reported liquidation price (Hyperliquid). */
  liquidationPx?: number | null;
  /** The same, computed by a paper engine. */
  liquidationPrice?: number | null;
  /** Funding since the position opened, USD, as reported by the exchange. */
  fundingSinceOpen?: number;
  marginMode?: "cross" | "isolated";
  leverage?: number;
}

export function PositionsTable({
  positions,
  onClose,
  onModify,
  onSelectSymbol,
}: {
  positions: PositionRow[];
  onClose: (id: string) => void;
  onModify?: (p: PositionRow) => void;
  onSelectSymbol?: (symbolName: string) => void;
}) {
  // Closing takes two taps: the first one only arms the button.
  const [closingId, setClosingId] = useState<string | null>(null);

  // Optional exchange detail: columns appear only when the adapter supplies it.
  const showLiq = positions.some((p) => p.liquidationPx !== undefined || p.liquidationPrice !== undefined);
  const showFunding = positions.some((p) => p.fundingSinceOpen !== undefined);
  const showMargin = positions.some((p) => p.marginMode !== undefined);

  if (positions.length === 0) {
    return (
      <div className="hidden h-full items-center justify-center text-muted-foreground text-xs md:flex">
        Açık pozisyon yok
      </div>
    );
  }

  return (
    <table lang="tr" className="rv-cards w-full text-[11px]">
      <thead className="sticky top-0 bg-card z-10">
        <tr>
          <th>Sembol</th>
          <th>Yön</th>
          <th>Miktar</th>
          <th>Giriş</th>
          <th>Güncel</th>
          <th>P&L</th>
          {showLiq && <th>Liq.</th>}
          {showFunding && <th title="Funding since the position opened, as reported by Hyperliquid">Funding</th>}
          {showMargin && <th>Margin</th>}
          <th>SL</th>
          <th>TP</th>
          <th>Zaman</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {positions.map((p) => (
          <tr
            key={p.id}
            className={cn("hover:bg-secondary/30", onSelectSymbol ? "cursor-pointer" : undefined)}
            onClick={() => onSelectSymbol?.(p.symbolName)}
            onKeyDown={(e) => {
              if (!onSelectSymbol) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectSymbol(p.symbolName);
              }
            }}
            tabIndex={onSelectSymbol ? 0 : undefined}
          >
            <td data-label="Sembol" className="font-semibold">{p.symbolName}</td>
            <td data-label="Yön" className={p.side === "LONG" ? "text-buy" : "text-sell"}>{p.side}</td>
            <td data-label="Miktar" className="font-mono">{p.quantity}</td>
            <td data-label="Giriş" className="font-mono">{formatNumber(p.entryPrice, priceDecimals(p.entryPrice))}</td>
            <td data-label="Güncel" className="font-mono">{p.currentPrice ? formatNumber(p.currentPrice, priceDecimals(p.currentPrice)) : "--"}</td>
            <td data-label="Kâr/Zarar" className={cn("font-mono font-semibold", pnlClass(p.unrealizedPnl))}>
              {p.unrealizedPnl >= 0 ? "+" : ""}
              {formatCurrency(p.unrealizedPnl)}
            </td>
            {showLiq && (
              <td data-label="Likidasyon" className="font-mono text-warning" data-testid="liq-price">
                {(p.liquidationPx ?? p.liquidationPrice) ? formatNumber((p.liquidationPx ?? p.liquidationPrice)!, priceDecimals(p.entryPrice)) : "--"}
              </td>
            )}
            {showFunding && (
              <td data-label="Funding" className="font-mono" data-testid="funding">
                {p.fundingSinceOpen !== undefined ? formatCurrency(p.fundingSinceOpen) : "--"}
              </td>
            )}
            {showMargin && (
              <td data-label="Teminat" className="capitalize" data-testid="margin-mode">
                {p.marginMode ?? "--"}
                {p.leverage ? ` ${p.leverage}x` : ""}
              </td>
            )}
            <td data-label="Zarar durdur" className="font-mono text-sell">
              {p.stopLoss ? formatNumber(p.stopLoss, priceDecimals(p.stopLoss)) : "--"}
            </td>
            <td data-label="Kâr al" className="font-mono text-buy">
              {p.takeProfit ? formatNumber(p.takeProfit, priceDecimals(p.takeProfit)) : "--"}
            </td>
            <td data-label="Zaman" className="text-muted-foreground">{formatDate(p.openedAt)}</td>
            <td className="rv-actions">
              <div className="flex gap-1">
                {onModify && closingId !== p.id && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onModify(p);
                    }}
                    className="px-1.5 py-0.5 text-[10px] rounded bg-accent/20 text-accent hover:bg-accent/30"
                  >
                    Düzenle
                  </button>
                )}
                {closingId === p.id && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setClosingId(null);
                    }}
                    className="px-1.5 py-0.5 text-[10px] rounded bg-secondary text-muted-foreground"
                  >
                    Vazgeç
                  </button>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (closingId !== p.id) return setClosingId(p.id);
                    setClosingId(null);
                    onClose(p.id);
                  }}
                  className={cn(
                    "px-1.5 py-0.5 text-[10px] rounded",
                    closingId === p.id ? "bg-destructive text-white font-semibold" : "bg-destructive/20 text-destructive hover:bg-destructive/30",
                  )}
                >
                  {closingId === p.id ? "Kapatmayı onayla" : "Kapat"}
                </button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
