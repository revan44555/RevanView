import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { getAdapter } from "../../adapter/registry.ts";
import type { LeverageSettings } from "../../adapter/types.ts";
import { askForAccount, demoAccounts } from "../../components/axin/account-panel.ts";
import { DisconnectedTradingBanner } from "../../components/ConnectionIndicator.tsx";
import { Button } from "../../components/ui/button.tsx";
import { roundToStep } from "../../crypto/core/math.ts";
import { setPanelQuantity } from "../../lib/panel-quantity.ts";
import { cn, formatCurrency, formatNumber } from "../../lib/utils.ts";
import { usePlaceOrder } from "../../services/queries.ts";
import type { PlaceOrderInput } from "../../services/schemas.ts";
import { toast } from "../../services/toast.ts";
import { getPipDigits } from "./utils.ts";
import type { OrderPanelProps } from "./OrderPanel.tsx";

type TicketType = "MARKET" | "LIMIT" | "STOP";
const TYPES: Array<[TicketType, string]> = [["MARKET", "Piyasa"], ["LIMIT", "Limit"], ["STOP", "Stop"]];
const LEVERAGES = [1, 3, 5, 10, 20, 50, 100];
const label = "text-[10px] uppercase tracking-wider text-muted-foreground";

const positive = (raw: string): number | undefined => {
  const n = Number(raw.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** The leveraged order ticket: size in USDT or coin, leverage, margin mode, liquidation preview. */
export function CryptoOrderPanel({ symbol, symbolInfo, tick, accountId, oneClick, onToggleOneClick, isFeedConnected = true, onOrderSuccess }: OrderPanelProps) {
  const derivatives = getAdapter().trading!.derivatives!;
  const digits = getPipDigits(symbolInfo as { tickSize?: number | string } | undefined, symbol);
  const [type, setType] = useState<TicketType>("MARKET");
  const [unit, setUnit] = useState<"quote" | "base">("quote");
  const [amount, setAmount] = useState("100");
  // Prices typed for one symbol mean nothing on another, so they are filed under it.
  const [prices, setPrices] = useState({ symbol, level: "", takeProfit: "", stopLoss: "" });
  const { level, takeProfit, stopLoss } = prices.symbol === symbol ? prices : { level: "", takeProfit: "", stopLoss: "" };
  const setPrice = (change: Partial<{ level: string; takeProfit: string; stopLoss: string }>) =>
    setPrices({ symbol, level, takeProfit, stopLoss, ...change });
  const setLevel = (v: string) => setPrice({ level: v });
  const [reduceOnly, setReduceOnly] = useState(false);
  const [more, setMore] = useState(false);
  const [confirming, setConfirming] = useState("");
  const [, setRevision] = useState(0);
  const placeOrder = usePlaceOrder();

  const terms = derivatives.terms(symbol);
  const switchable = Boolean(demoAccounts());
  const spot = terms.kind === "spot";
  const noAccount = switchable && !accountId;
  const price = (type === "MARKET" ? undefined : positive(level)) ?? (tick ? (tick.bid + tick.ask) / 2 : undefined);
  const entered = positive(amount);
  const quantity = entered && price ? roundToStep(unit === "quote" ? entered / price : entered, terms.quantityStep, "down") : 0;
  useEffect(() => setPanelQuantity(String(quantity)), [quantity]);
  // A pending confirmation belongs to what was on screen when it was asked.
  const pending = (side: "BUY" | "SELL") => [side, symbol, type, amount, unit, level, takeProfit, stopLoss, reduceOnly].join("|");

  const input = (side: "BUY" | "SELL"): PlaceOrderInput => ({
    accountId: accountId ?? "",
    symbol,
    side,
    type,
    quantity,
    price: type === "LIMIT" ? positive(level) : undefined,
    stopPrice: type === "STOP" ? positive(level) : undefined,
    takeProfit: reduceOnly ? undefined : positive(takeProfit),
    stopLoss: reduceOnly ? undefined : positive(stopLoss),
    reduceOnly: reduceOnly || undefined,
  });

  const configure = (change: Partial<LeverageSettings>) => {
    try {
      derivatives.configure(symbol, { leverage: terms.leverage, marginMode: terms.marginMode, ...change });
      setRevision((n) => n + 1);
    } catch (error) {
      toast.warning("Kaldıraç değiştirilemedi", (error as Error).message);
    }
  };

  const submit = (side: "BUY" | "SELL") => {
    if (askForAccount()) return;
    if (!isFeedConnected || !accountId) return;
    if (!(quantity > 0)) return toast.warning("Geçersiz miktar", `En az ${terms.minQuantity} ${terms.baseAsset}`);
    if (type !== "MARKET" && !positive(level)) return toast.warning("Fiyat eksik", "Geçerli bir fiyat girin");
    if (!oneClick && confirming !== pending(side)) return setConfirming(pending(side));
    setConfirming("");
    placeOrder.mutate(input(side), {
      onSuccess: () => {
        toast.success(type === "MARKET" ? "İşlem gerçekleşti" : "Emir verildi", `${side === "BUY" ? "AL" : "SAT"} ${quantity} ${terms.baseAsset}`);
        setPrice({ takeProfit: "", stopLoss: "" });
        onOrderSuccess?.();
      },
      onError: (error) => toast.error("Emir verilemedi", (error as Error).message),
    });
  };

  const fill = (share: number) => {
    // Leave room for the entry fee.
    const value = (terms.available * share * terms.leverage) / (1 + terms.takerFee * terms.leverage);
    setUnit("quote");
    setAmount(String(Math.max(0, Math.floor(value * 0.998))));
  };

  const long = quantity > 0 ? derivatives.preview(input("BUY")) : null;
  const short = quantity > 0 ? derivatives.preview(input("SELL")) : null;
  // With a large balance behind a small position the level is far outside any market: show none.
  const liq = (value: number | null | undefined) => (value && price && value < price * 10 ? formatNumber(value, digits) : "—");
  const row = (name: string, value: string) => (
    <div className="flex justify-between gap-2">
      <span className="text-muted-foreground">{name}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
  const field = (name: string, value: string, set: (v: string) => void, placeholder = "") => (
    <label className="block">
      <span className={label}>{name}</span>
      <input inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => set(e.target.value)} className="mt-1 w-full font-mono text-sm" />
    </label>
  );

  if (terms.kind === "inverse") {
    return (
      <div lang="tr" className="space-y-2 p-3 text-xs">
        <span className="text-sm font-semibold">{symbol} · COIN-M</span>
        <p className="text-muted-foreground">Coin teminatlı sözleşmelerde demo işlem yok; grafik ve fiyat izlenebilir. İşlem için Spot veya USDT-M paritesi seçin.</p>
      </div>
    );
  }

  return (
    <div lang="tr" className="h-full space-y-3 overflow-y-auto p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">{symbol.replace(/\.S$/, "")} · {spot ? "Spot" : "Vadeli"}</span>
        <span className="font-mono text-xs text-muted-foreground">{tick ? formatNumber((tick.bid + tick.ask) / 2, digits) : "—"}</span>
      </div>
      <div className="flex items-center justify-end gap-2">
        {!spot && (
          <>
        <div className="flex overflow-hidden rounded-lg border border-border text-xs">
          {(["cross", "isolated"] as const).map((mode) => (
            <button key={mode} type="button" aria-pressed={terms.marginMode === mode} onClick={() => configure({ marginMode: mode })} className={cn("px-3 py-1.5", terms.marginMode === mode && "bg-secondary font-semibold")}>
              {mode === "cross" ? "Cross" : "İzole"}
            </button>
          ))}
        </div>
        <select aria-label="Kaldıraç" value={terms.leverage} onChange={(e) => configure({ leverage: Number(e.target.value) })} className="min-w-0 flex-1 text-sm font-semibold">
          {[...new Set([...LEVERAGES.filter((l) => l <= terms.maxLeverage), terms.leverage, terms.maxLeverage])].sort((a, b) => a - b).map((l) => (
            <option key={l} value={l}>{l}x</option>
          ))}
        </select>
          </>
        )}
        {onToggleOneClick && (
          <button type="button" aria-pressed={oneClick} onClick={onToggleOneClick} className={cn("rounded-lg border border-border px-2 py-1.5 text-[10px]", oneClick && "bg-secondary font-semibold")}>
            Tek tık
          </button>
        )}
      </div>

      <div className="flex gap-1 rounded-lg bg-secondary p-1 text-xs">
        {TYPES.map(([value, name]) => (
          <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)} className={cn("flex-1 rounded-md py-1.5", type === value && "bg-background font-semibold")}>
            {name}
          </button>
        ))}
      </div>

      {type !== "MARKET" && field(type === "LIMIT" ? "Limit fiyatı" : "Tetik fiyatı", level, setLevel, price ? formatNumber(price, digits) : "")}

      <div>
        <div className="flex items-end gap-2">
          <div className="flex-1">{field(`Büyüklük (${unit === "quote" ? terms.quoteAsset : terms.baseAsset})`, amount, setAmount)}</div>
          <button type="button" onClick={() => { setUnit(unit === "quote" ? "base" : "quote"); setAmount(unit === "quote" ? String(quantity || "") : String(Math.round(quantity * (price ?? 0)) || "")); }} className="h-9 rounded-lg border border-border px-2 text-[10px]">
            ⇄ {unit === "quote" ? terms.baseAsset : terms.quoteAsset}
          </button>
        </div>
        <div className="mt-1 flex gap-1">
          {[0.1, 0.25, 0.5, 1].map((share) => (
            <button key={share} type="button" onClick={() => fill(share)} className="flex-1 rounded border border-border py-1 text-[10px] hover:bg-secondary">
              %{share * 100}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[10px] text-muted-foreground">≈ {quantity} {terms.baseAsset} · Kullanılabilir {formatCurrency(terms.available)}</p>
      </div>

      {spot && terms.positionQuantity > 0 && (
        <button type="button" onClick={() => { setUnit("base"); setAmount(String(terms.positionQuantity)); }} className="w-full rounded border border-border py-1.5 text-[11px] hover:bg-secondary">
          Elimdekinin tamamını seç (satış için)
        </button>
      )}

      {/* Optional settings stay folded so the ticket reads at a glance. */}
      <button type="button" aria-expanded={more} onClick={() => { if (more) { setReduceOnly(false); setPrice({ takeProfit: "", stopLoss: "" }); } setMore(!more); }} className="flex w-full items-center justify-between text-xs text-muted-foreground">
        <span>Kâr al / Zarar durdur{terms.positionQuantity !== 0 ? " · Azaltma" : ""}</span>
        <ChevronDown className={cn("h-4 w-4", more && "rotate-180")} />
      </button>
      {more && !reduceOnly && (
        <div className="grid grid-cols-2 gap-2">
          {field("Kâr al", takeProfit, (v) => setPrice({ takeProfit: v }))}
          {field("Zarar durdur", stopLoss, (v) => setPrice({ stopLoss: v }))}
        </div>
      )}
      {more && !spot && terms.positionQuantity !== 0 && (
        <label className="flex min-h-11 items-center gap-2 text-xs">
          <input type="checkbox" className="h-5 w-5 !min-h-5 !min-w-5 shrink-0" checked={reduceOnly} onChange={(e) => setReduceOnly(e.target.checked)} />
          Sadece pozisyon azalt ({terms.positionQuantity > 0 ? "Long" : "Short"} {Math.abs(terms.positionQuantity)} {terms.baseAsset})
        </label>
      )}

      <div className="space-y-1 text-[11px]">
        {row("Teminat · Komisyon", long ? `${formatCurrency(Math.max(long.margin, short?.margin ?? 0))} · ${formatCurrency(long.fee)}` : "—")}
        {spot
          ? row("Eldeki", `${terms.positionQuantity} ${terms.baseAsset}`)
          : row("Likidasyon Long · Short", `${liq(long?.liquidation)} · ${liq(short?.liquidation)}`)}
      </div>

      {!isFeedConnected && <DisconnectedTradingBanner />}
      <div className="grid grid-cols-2 gap-2">
        {(["BUY", "SELL"] as const).map((side) => (
          <Button key={side} variant={side === "BUY" ? "buy" : "sell"} className="w-full" loading={placeOrder.isPending} disabled={(!accountId && !noAccount) || !isFeedConnected || placeOrder.isPending} onClick={() => submit(side)}>
            {confirming === pending(side) ? "Onayla" : side === "BUY" ? (spot ? "Al" : "Al / Long") : spot ? "Sat" : "Sat / Short"}
          </Button>
        ))}
      </div>

      {noAccount && <p className="text-center text-[11px] text-muted-foreground">Demo hesabınız yok. Al veya Sat’a basınca açabilirsiniz.</p>}
      {!switchable && (
        <button
          type="button"
          onClick={() => {
            if (window.confirm("Demo hesap sıfırlansın mı? Tüm pozisyon, emir ve geçmiş silinir.")) {
              derivatives.reset();
              window.location.reload();
            }
          }}
          className="w-full text-center text-[10px] text-muted-foreground underline"
        >
          Demo hesabı sıfırla
        </button>
      )}
    </div>
  );
}
