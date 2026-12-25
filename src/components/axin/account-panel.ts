/** Opens the demo account panel from anywhere: the balance, or a trade with no account. */
import { create } from "zustand";
import { getAdapter, hasAdapter } from "../../adapter/registry.ts";

export type AccountView = "ask" | "details" | "new";

export const useAccountPanel = create<{ view: AccountView | null; show: (view: AccountView | null) => void }>((set) => ({
  view: null,
  show: (view) => set({ view }),
}));

export const demoAccounts = () => (hasAdapter() ? getAdapter().trading?.demoAccounts : undefined);

/** True when the trader has no account yet, after asking whether to open one. */
export function askForAccount(): boolean {
  const accounts = demoAccounts();
  if (!accounts || accounts.list().length > 0) return false;
  useAccountPanel.getState().show("ask");
  return true;
}
