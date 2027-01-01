import type { SeriesOverview } from "#lib/ipc/bindings.ts";
import { seriesReadingDirection } from "#lib/reader/reading-direction.svelte.ts";

import type { CoverSeries } from "./cover-change.svelte.ts";

/** What changing a series' cover needs to know of it. */
export function coverSeriesOf(overview: SeriesOverview): CoverSeries {
  const { id, bookCount, sections, connection, hasChosenCover } = overview;
  return {
    id,
    bookCount,
    hasManySections: sections.length > 1,
    isOutOfReach: connection.kind === "notConnected",
    showsChosen: hasChosenCover === true,
    direction: seriesReadingDirection(id, null, null).direction,
  };
}
