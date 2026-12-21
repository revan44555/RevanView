import type { IChartApi } from "lightweight-charts";

interface ChartSyncGroup {
  charts: Set<IChartApi>;
  syncing: boolean;
}

const chartSyncGroups = new Map<string, ChartSyncGroup>();

/**
 * Synchronize visible calendar-time ranges for charts in the same workspace.
 * Each workspace has its own re-entrancy guard, so updates in one workspace
 * cannot suppress legitimate synchronization in another.
 * Returns an idempotent cleanup function for React effect teardown.
 */
export function registerChartSync(chart: IChartApi, groupId: string): () => void {
  let group = chartSyncGroups.get(groupId);
  if (!group) {
    group = { charts: new Set<IChartApi>(), syncing: false };
    chartSyncGroups.set(groupId, group);
  }
  group.charts.add(chart);

  const handleRangeChange = () => {
    if (group!.syncing) return;
    const visibleRange = chart.timeScale().getVisibleRange();
    if (!visibleRange) return;

    group!.syncing = true;
    try {
      for (const peer of group!.charts) {
        if (peer === chart) continue;
        try {
          peer.timeScale().setVisibleRange(visibleRange);
        } catch {
          // A peer may not yet have data covering this time window.
        }
      }
    } finally {
      group!.syncing = false;
    }
  };

  chart.timeScale().subscribeVisibleTimeRangeChange(handleRangeChange);

  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    chart.timeScale().unsubscribeVisibleTimeRangeChange(handleRangeChange);
    group!.charts.delete(chart);
    if (group!.charts.size === 0) chartSyncGroups.delete(groupId);
  };
}
