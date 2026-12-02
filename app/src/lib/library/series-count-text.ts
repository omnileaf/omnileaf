import type { LibraryGrouping } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

const NAMED_GROUPINGS: Partial<
  Record<LibraryGrouping, (inputs: { series: string }) => string>
> = {
  creator: m.library_series_by_creator,
};

export interface CountedLibrary {
  readonly count: number;
  readonly hidden?: number | undefined;
  readonly groupBy?: LibraryGrouping | undefined;
}

function countLine(count: number): string {
  return count === 0
    ? m.library_no_series()
    : m.library_series_count({ count });
}

export function seriesCountText({
  count,
  hidden = 0,
  groupBy = "none",
}: CountedLibrary): string {
  const series = countLine(count);
  const shown =
    hidden === 0
      ? series
      : m.library_series_and_hidden({
          series,
          hidden: m.library_hidden_count({ count: hidden }),
        });
  return NAMED_GROUPINGS[groupBy]?.({ series: shown }) ?? shown;
}
