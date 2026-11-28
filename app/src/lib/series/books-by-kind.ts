import type { SeriesOverview } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { sectionCount } from "#lib/series-sections/section-names.ts";

export type CountedBooks = Pick<SeriesOverview, "bookCount" | "sections">;

function placesEveryBook({ bookCount, sections }: CountedBooks): boolean {
  const placed = sections.reduce((sum, section) => sum + section.bookCount, 0);
  return sections.length > 0 && placed === bookCount;
}

export function booksByKind(series: CountedBooks): string {
  return placesEveryBook(series)
    ? series.sections.map((section) => sectionCount(section)).join(" · ")
    : m.library_series_books({ count: series.bookCount });
}
