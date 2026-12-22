import { safeStorage } from "../../lib/safe-storage.ts";

export type ChartLayout = 1 | 2 | 4;

export const WORKSPACE_KEY = "rv_workspace_layout";

/** The saved chart layout, read before the workspace mounts. */
export function loadLayout(): ChartLayout {
  try {
    const layout = (JSON.parse(safeStorage.getItem(WORKSPACE_KEY) ?? "null") as { layout?: number } | null)?.layout;
    return layout === 2 || layout === 4 ? layout : 1;
  } catch {
    return 1;
  }
}
