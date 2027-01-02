import type {
  BookSection,
  NumberRange,
  SeriesSection,
  VolumesRead,
} from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";
import type { BooksHeading } from "#lib/series/books-heading.ts";

import { missingVolumeCount } from "./book-number-words";
import { sectionCount } from "./section-names";

export interface HeadedSeries {
  readonly sections: readonly SeriesSection[];
  readonly missingVolumes: readonly NumberRange[];
  readonly lastVolume: number | null;
  readonly volumesRead: VolumesRead | null;
  readonly readCount: number;
}

function volumesInFolder(volumes: SeriesSection, series: HeadedSeries) {
  return series.volumesRead?.volumes ?? volumes.bookCount;
}

function volumesReadCount(series: HeadedSeries): number {
  return series.volumesRead?.read ?? series.readCount;
}

export function numberedSections(series: HeadedSeries): SeriesSection[] {
  return series.sections.map((shown) =>
    shown.section === "volumes"
      ? {
          ...shown,
          bookCount:
            volumesInFolder(shown, series) +
            missingVolumeCount(series.missingVolumes),
        }
      : shown,
  );
}

function volumesLine(volumes: SeriesSection, series: HeadedSeries): string {
  const read = volumesReadCount(series);
  return series.missingVolumes.length > 0
    ? m.series_in_folder_and_read({
        inFolder: volumesInFolder(volumes, series),
        read,
      })
    : m.series_read_only({ read });
}

function chaptersLine(chapters: SeriesSection, series: HeadedSeries): string {
  const read = m.series_read_only({ read: chapters.readCount });
  return series.lastVolume === null
    ? read
    : m.series_ordered_line({
        order: m.series_after_volume({ number: series.lastVolume }),
        line: read,
      });
}

function inFolder(shown: SeriesSection, series: HeadedSeries): SeriesSection {
  return shown.section === "volumes"
    ? { ...shown, bookCount: volumesInFolder(shown, series) }
    : shown;
}

/** The sections of a list that draws no row for a missing volume. */
export function sectionsInFolder(series: HeadedSeries): SeriesSection[] {
  return series.sections.map((shown) => inFolder(shown, series));
}

export function tabHeading(
  shown: SeriesSection,
  series: HeadedSeries,
): BooksHeading {
  const read =
    shown.section === "volumes"
      ? (series.volumesRead?.read ?? shown.readCount)
      : shown.readCount;
  return {
    title: sectionCount(inFolder(shown, series)),
    line: m.series_read_only({ read }),
  };
}

export function sectionHeading(
  section: BookSection,
  series: HeadedSeries,
): BooksHeading {
  const shown = series.sections.find((each) => each.section === section) ?? {
    section,
    bookCount: 0,
    readCount: 0,
  };
  const [counted] = numberedSections({ ...series, sections: [shown] });
  const title = sectionCount(counted ?? shown);
  switch (section) {
    case "volumes":
      return { title, line: volumesLine(shown, series) };
    case "chapters":
      return { title, line: chaptersLine(shown, series) };
    case "specials":
      return { title, line: m.series_read_only({ read: shown.readCount }) };
  }
}
