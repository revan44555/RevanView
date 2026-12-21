import type { IChartApi } from "lightweight-charts";

const chartSyncGroups = new Map<string, Set<IChartApi>>();
let syncingChartRange = false;

/**
 * Synchronize visible calendar-time ranges for charts in the same workspace.
 * Returns an idempotent cleanup function for React effect teardown.
 */
export function registerChartSync(chart: IChartApi, groupId: string): () => void {
  let group = chartSyncGroups.get(groupId);
  if (!group) {
    group = new Set<IChartApi>();
    chartSyncGroups.set(groupId, group);
  }
  group.add(chart);

  const handleRangeChange = () => {
    if (syncingChartRange) return;
    const visibleRange = chart.timeScale().getVisibleRange();
    if (!visibleRange) return;

    syncingChartRange = true;
    try {
      for (const peer of group!) {
        if (peer === chart) continue;
        try {
          peer.timeScale().setVisibleRange(visibleRange);
        } catch {
          // A peer may not yet have data covering this time window.
        }
      }
    } finally {
      syncingChartRange = false;
    }
  };

  chart.timeScale().subscribeVisibleTimeRangeChange(handleRangeChange);

  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    chart.timeScale().unsubscribeVisibleTimeRangeChange(handleRangeChange);
    group!.delete(chart);
    if (group!.size === 0) chartSyncGroups.delete(groupId);
  };
}
