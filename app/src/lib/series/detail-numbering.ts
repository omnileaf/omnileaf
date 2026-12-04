import type { NumberRange, NumberRangeSummary } from "#lib/ipc/bindings.ts";
import { joinedList } from "#lib/language/joined-list.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

const DISPLAYED_MISSING_RANGES = 12;

function numberWords(
  summary: NumberRangeSummary | undefined,
): string | undefined {
  if (summary === undefined || summary.ranges.length === 0) {
    return undefined;
  }
  const numbers = new Intl.NumberFormat(getLocale());
  const ranges = joinedList(
    summary.ranges.map(({ first, last }) =>
      first === last ? numbers.format(first) : numbers.formatRange(first, last),
    ),
  );
  return summary.moreRanges === 0
    ? ranges
    : m.series_detail_more_ranges({ ranges, count: summary.moreRanges });
}

export function detailedVolumes(
  present: NumberRangeSummary | undefined,
  missing: readonly NumberRange[],
): string | undefined {
  const known = numberWords(present);
  const absent = numberWords({
    ranges: missing.slice(0, DISPLAYED_MISSING_RANGES),
    moreRanges: Math.max(0, missing.length - DISPLAYED_MISSING_RANGES),
  });
  if (absent === undefined) {
    return known;
  }
  return known === undefined
    ? m.series_detail_missing_volumes({ missing: absent })
    : m.series_detail_volumes_with_missing({ present: known, missing: absent });
}

export function detailedChapters(
  summary: NumberRangeSummary | undefined,
  lastVolume: number | null,
): string | undefined {
  const chapters = numberWords(summary);
  return chapters === undefined || lastVolume === null
    ? chapters
    : m.series_detail_chapters_after_volume({ chapters, volume: lastVolume });
}
