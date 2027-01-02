import type {
  Platform,
  SeriesOverview,
  SeriesSection,
} from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { m } from "#lib/paraglide/messages.js";
import { missingVolumeCount } from "#lib/series-sections/book-number-words.ts";
import { sectionCount } from "#lib/series-sections/section-names.ts";

export type CountedBooks = Pick<
  SeriesOverview,
  "bookCount" | "sections" | "volumesRead" | "missingVolumes"
>;

const COUNTS_BY_KIND = {
  android: "always",
  ios: "never",
  linux: "whenWide",
  macos: "never",
  windows: "never",
} as const satisfies Record<Platform, "always" | "whenWide" | "never">;

/** Whether a series counts its volumes, chapters and specials rather than its files. */
export function countsByKind(platform: Platform, width: WidthClass): boolean {
  const counts = COUNTS_BY_KIND[platform];
  return counts === "always" || (counts === "whenWide" && width === "expanded");
}

function placesEveryBook({ bookCount, sections }: CountedBooks): boolean {
  const placed = sections.reduce((sum, section) => sum + section.bookCount, 0);
  return sections.length > 0 && placed === bookCount;
}

function countedSection(
  { section, bookCount }: SeriesSection,
  { volumesRead, missingVolumes }: CountedBooks,
): string {
  return sectionCount({
    section,
    bookCount:
      section === "volumes" && volumesRead !== null
        ? volumesRead.volumes + missingVolumeCount(missingVolumes)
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
