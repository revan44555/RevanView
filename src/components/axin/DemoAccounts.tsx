import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Trash2, X } from "lucide-react";
import type { DemoAccount, DemoAccountControls, LeverageSettings } from "../../adapter/types.ts";
import { getAdapter } from "../../adapter/registry.ts";
import { cn, formatCurrency } from "../../lib/utils.ts";
import { toast } from "../../services/toast.ts";
import { useTradingStore } from "../../services/trading-store.ts";
import { demoAccounts, useAccountPanel } from "./account-panel.ts";

const LEVERAGES = [1, 3, 5, 10, 20, 50, 100, 125];
const QUICK_BALANCES = [1_000, 10_000, 100_000];
const primary = "min-h-11 w-full rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground";
const secondary = "min-h-11 w-full rounded-lg border border-border px-3 text-sm";

/** Keeps the screen in step with the active account and draws the panel. */
export function DemoAccountHost() {
  const accounts = demoAccounts();
  const queryClient = useQueryClient();
  const view = useAccountPanel((s) => s.view);
  const show = useAccountPanel((s) => s.show);
  const [, setRevision] = useState(0);

  useEffect(
    () =>
      accounts?.subscribe(() => {
        setRevision((n) => n + 1);
        void useTradingStore
          .getState()
          .loadAccounts()
          .then(async () => {
            const { loadPositions, loadOrders } = useTradingStore.getState();
            await Promise.all([loadPositions(), loadOrders()]);
            await queryClient.invalidateQueries();
          })
          .catch(() => {});
      }),
    [accounts, queryClient],
  );

  if (!accounts || !view) return null;
  const list = accounts.list();
  const title = view === "new" ? "Yeni demo hesap" : view === "ask" ? "Hesabınız yok" : "Demo hesap";

  return (
    <div lang="tr" className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 md:items-center">
      <button type="button" aria-label="Paneli kapat" tabIndex={-1} className="absolute inset-0 cursor-default" onClick={() => show(null)} />
      <div role="dialog" aria-modal="true" aria-label={title} className="relative flex max-h-[92dvh] w-full max-w-sm flex-col rounded-t-2xl border border-border bg-card shadow-2xl md:rounded-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-border py-1 pl-4 pr-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button type="button" aria-label="Kapat" onClick={() => show(null)} className="flex h-11 w-11 items-center justify-center">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto p-4">
          {view === "ask" && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">İşlem açmak için bir demo hesap gerekiyor. Şimdi açmak ister misiniz?</p>
              <button type="button" className={primary} onClick={() => show("new")}>Demo hesap aç</button>
              <button type="button" className={secondary} onClick={() => show(null)}>Vazgeç</button>
            </div>
          )}
          {view === "new" && <NewAccountForm accounts={accounts} count={list.length} onDone={() => show(null)} />}
          {view === "details" && <Details accounts={accounts} list={list} onNew={() => show("new")} />}
        </div>
      </div>
    </div>
  );
}

function NewAccountForm({ accounts, count, onDone }: { accounts: DemoAccountControls; count: number; onDone: () => void }) {
  const [name, setName] = useState("");
  const [balance, setBalance] = useState("");
  const [leverage, setLeverage] = useState(10);
  const [marginMode, setMarginMode] = useState<LeverageSettings["marginMode"]>("cross");
  const label = "mb-1 block text-[11px] uppercase tracking-wider text-muted-foreground";

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        try {
          accounts.create({ name, balance: Number(balance.replace(",", ".")), leverage, marginMode });
          toast.success("Hesap açıldı", "Artık işlem açabilirsiniz");
          onDone();
        } catch (error) {
          toast.warning("Hesap açılamadı", (error as Error).message);
        }
      }}
    >
      <label className="block">
        <span className={label}>Hesap adı</span>
        <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={`Hesap ${count + 1}`} className="w-full text-sm" />
      </label>
      <div>
        <label className="block">
          <span className={label}>Bakiye (USDT)</span>
          <input inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="Örn. 5000" className="w-full font-mono text-sm" />
        </label>
        <div className="mt-1 flex gap-1">
          {QUICK_BALANCES.map((value) => (
            <button key={value} type="button" onClick={() => setBalance(String(value))} className="min-h-9 flex-1 rounded border border-border text-xs">
              {value.toLocaleString("tr-TR")}
            </button>
          ))}
        </div>
      </div>
      <label className="block">
        <span className={label}>Kaldıraç</span>
        <select value={leverage} onChange={(e) => setLeverage(Number(e.target.value))} className="w-full text-sm">
          {LEVERAGES.map((l) => (
            <option key={l} value={l}>{l}x</option>
          ))}
        </select>
      </label>
      <div>
        <span className={label}>Teminat türü</span>
        <div className="flex gap-1 rounded-lg bg-secondary p-1 text-xs">
          {(["cross", "isolated"] as const).map((mode) => (
            <button key={mode} type="button" aria-pressed={marginMode === mode} onClick={() => setMarginMode(mode)} className={cn("min-h-9 flex-1 rounded-md", marginMode === mode && "bg-background font-semibold")}>
              {mode === "cross" ? "Cross" : "İzole"}
            </button>
          ))}
        </div>
      </div>
      <button type="submit" className={primary}>Hesabı aç</button>
    </form>
  );
}

function Details({ accounts, list, onNew }: { accounts: DemoAccountControls; list: DemoAccount[]; onNew: () => void }) {
  const active = list.find((a) => a.active);
  const account = useTradingStore((s) => s.accounts.find((a) => a.id === s.activeAccountId));
  // Reset and delete take two taps.
  const [armed, setArmed] = useState<string | null>(null);
  const attempt = (run: () => void) => {
    try {
      run();
    } catch (error) {
      toast.warning("Yapılamadı", (error as Error).message);
    }
  };
  const twoTap = (key: string, run: () => void) => () => {
    if (armed !== key) return setArmed(key);
    setArmed(null);
    attempt(run);
  };

  const balance = account?.balance ?? active?.balance ?? 0;
  const equity = account?.equity ?? balance;
  const open = equity - balance;
  const total = equity - (active?.startingBalance ?? balance);
  const signed = (value: number) => `${value >= 0 ? "+" : "-"}${formatCurrency(Math.abs(value))}`;
  const rows: Array<[string, string, string?]> = [
    ["Açık K/Z", signed(open), open >= 0 ? "text-buy" : "text-sell"],
    ["Toplam değer", formatCurrency(equity)],
    ["Kullanılan teminat", formatCurrency(account?.margin ?? 0)],
    ["Kullanılabilir", formatCurrency(account?.freeMargin ?? balance)],
    ["Başlangıç bakiyesi", formatCurrency(active?.startingBalance ?? balance)],
    ["Başlangıçtan beri", signed(total), total >= 0 ? "text-buy" : "text-sell"],
    ["Kaldıraç", `${active?.leverage ?? 10}x · ${active?.marginMode === "isolated" ? "İzole" : "Cross"}`],
  ];

  return (
    <div className="space-y-3">
      {active && (
        <>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{active.name} · Bakiye</div>
            <div className="font-mono text-2xl font-semibold tabular-nums">{formatCurrency(balance)}</div>
          </div>
          <dl className="space-y-1 text-xs">
            {rows.map(([name, value, tone]) => (
              <div key={name} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{name}</dt>
                <dd className={cn("font-mono tabular-nums", tone)}>{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}

      {list.length > 1 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {list.map((a) => (
            <li key={a.id}>
              <button type="button" aria-pressed={a.active} onClick={() => attempt(() => accounts.select(a.id))} className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm">
                <Check className={cn("h-4 w-4 shrink-0", !a.active && "invisible")} />
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{formatCurrency(a.active ? balance : a.balance)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" className={cn(primary, "flex items-center justify-center gap-2")} onClick={onNew}>
        <Plus className="h-4 w-4" /> Yeni hesap
      </button>
      {active && (
        <div className="flex gap-2">
          <button
            type="button"
            className={secondary}
            onClick={twoTap("reset", () => getAdapter().trading?.derivatives?.reset())}
          >
            {armed === "reset" ? "Onayla: sıfırla" : "Sıfırla"}
          </button>
          <button type="button" className={cn(secondary, "flex items-center justify-center gap-2 text-sell")} onClick={twoTap("remove", () => accounts.remove(active.id))}>
            <Trash2 className="h-4 w-4" /> {armed === "remove" ? "Onayla: sil" : "Hesabı sil"}
          </button>
        </div>
      )}
    </div>
  );
}
