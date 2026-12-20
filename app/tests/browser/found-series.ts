import type { FoundSeries, LibrarySeries } from "../../src/lib/ipc/bindings.ts";
import type { Wire } from "../../src/lib/ipc/fake-backend.ts";

/** Series a fake search finds by their titles, with no place to read on from. */
export function foundByTitle(
  series: readonly Wire<LibrarySeries>[],
): Wire<FoundSeries>[] {
  return series.map((one) => ({
    series: one,
    matched: [{ field: "title" }],
    place: null,
  }));
}
