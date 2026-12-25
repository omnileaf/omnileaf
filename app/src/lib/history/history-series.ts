import type { HistoryEntry } from "#lib/ipc/bindings.ts";

export interface HistorySeries {
  readonly key: string;
  readonly latest: HistoryEntry;
  readonly entries: readonly HistoryEntry[];
}

export function historySeries(
  entries: readonly HistoryEntry[],
): readonly HistorySeries[] {
  const byDayAndSeries = new Map<
    string,
    { key: string; latest: HistoryEntry; entries: HistoryEntry[] }
  >();
  for (const entry of entries) {
    const key = `${String(entry.day.day)}:${entry.series}`;
    const series = byDayAndSeries.get(key);
    if (series === undefined) {
      byDayAndSeries.set(key, { key, latest: entry, entries: [entry] });
    } else {
      series.entries.push(entry);
      if (entry.startedAtMs > series.latest.startedAtMs) {
        series.latest = entry;
      }
    }
  }
  return [...byDayAndSeries.values()];
}
