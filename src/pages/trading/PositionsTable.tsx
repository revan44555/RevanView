import { useState } from "react";
import { toast } from "../../services/toast.ts";
import { X, Scissors } from "lucide-react";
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
  onPartialClose,
  onSelectSymbol,
}: {
  positions: PositionRow[];
  onClose: (id: string) => void;
  onModify?: (p: PositionRow) => void;
  onPartialClose?: (id: string, quantity: number) => void;
  onSelectSymbol?: (symbolName: string) => void;
}) {
  const [partialCloseId, setPartialCloseId] = useState<string | null>(null);
  const [partialQty, setPartialQty] = useState("");

  // Optional exchange detail: columns appear only when the adapter supplies it.
  const showLiq = positions.some((p) => p.liquidationPx !== undefined || p.liquidationPrice !== undefined);
  const showFunding = positions.some((p) => p.fundingSinceOpen !== undefined);
  const showMargin = positions.some((p) => p.marginMode !== undefined);

  if (positions.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground text-xs">
        Açık pozisyon yok
      </div>
    );
  }

  const handlePartialSubmit = (positionId: string, maxQty: number) => {
    const qty = parseFloat(partialQty);
    // Explain the rejection instead of swallowing the click: an out-of-range
    // value previously looked identical to a successful partial close.
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.warning("Invalid Quantity", "Enter a positive quantity to close");
      return;
    }
    if (qty >= maxQty) {
      toast.warning(
        "Quantity Too Large",
        `Enter less than ${maxQty} — use Close to exit the whole position`,
      );
      return;
    }
    onPartialClose?.(positionId, qty);
    setPartialCloseId(null);
    setPartialQty("");
  };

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
              {partialCloseId === p.id ? (
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    value={partialQty}
                    onChange={(e) => setPartialQty(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    placeholder={`Max ${p.quantity}`}
                    min={0}
                    max={p.quantity}
                    step="any"
                    className="w-16 h-5 text-[10px] rounded border border-border bg-background px-1 font-mono"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handlePartialSubmit(p.id, p.quantity);
                      if (e.key === "Escape") {
                        setPartialCloseId(null);
                        setPartialQty("");
                      }
                    }}
                  />
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePartialSubmit(p.id, p.quantity);
                    }}
                    className="px-1 py-0.5 text-[9px] rounded bg-warning/20 text-warning hover:bg-warning/30"
                  >
                    Go
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setPartialCloseId(null);
                      setPartialQty("");
                    }}
                    className="px-1 py-0.5 text-[9px] rounded bg-secondary text-muted-foreground hover:bg-secondary/80"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              ) : (
                <div className="flex gap-1">
                  {onModify && (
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
                  {onPartialClose && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setPartialCloseId(p.id);
                        setPartialQty("");
                      }}
                      className="px-1.5 py-0.5 text-[10px] rounded bg-warning/20 text-warning hover:bg-warning/30 flex items-center gap-0.5"
                      title="Kısmi kapatma"
                    >
                      <Scissors className="h-2.5 w-2.5" /> Kısmi
                    </button>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onClose(p.id);
                    }}
                    className="px-1.5 py-0.5 text-[10px] rounded bg-destructive/20 text-destructive hover:bg-destructive/30"
                  >
                    Kapat
                  </button>
                </div>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
