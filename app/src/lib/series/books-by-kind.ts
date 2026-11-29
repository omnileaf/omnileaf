import type { SeriesOverview, SeriesSection } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import { sectionCount } from "#lib/series-sections/section-names.ts";

export type CountedBooks = Pick<
  SeriesOverview,
  "bookCount" | "sections" | "volumesRead"
>;

function placesEveryBook({ bookCount, sections }: CountedBooks): boolean {
  const placed = sections.reduce((sum, section) => sum + section.bookCount, 0);
  return sections.length > 0 && placed === bookCount;
}

function countedSection(
  { section, bookCount }: SeriesSection,
  { volumesRead }: CountedBooks,
): string {
  return sectionCount({
    section,
    bookCount:
      section === "volumes" && volumesRead !== null
        ? volumesRead.volumes
        : bookCount,
  });
}

export function booksByKind(series: CountedBooks): string {
  return placesEveryBook(series)
    ? series.sections
        .map((section) => countedSection(section, series))
        .join(" · ")
    : m.library_series_books({ count: series.bookCount });
}
