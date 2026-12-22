/** The quantity currently typed in the order panel, so chart orders use the same size. */
let panelQuantity: number | null = null;

export function setPanelQuantity(raw: string): void {
  const n = parseFloat(raw);
  panelQuantity = Number.isFinite(n) && n > 0 ? n : null;
}

export function getPanelQuantity(fallback = 0.01): number {
  return panelQuantity ?? fallback;
}
