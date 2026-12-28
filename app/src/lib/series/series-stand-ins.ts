import type {
  BookPlace,
  ChapterHit,
  HistoryEntry,
  NumberRange,
  OpenedBook,
  SeriesBook,
  SeriesNeighbour,
  SeriesOverview,
  SeriesVolume,
} from "#lib/ipc/bindings.ts";
import { type NamedSeries, standInLook } from "#lib/library/series-look.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import {
  folderStandIn,
  tagStandIn,
  writerStandIn,
} from "#lib/screenshot-mode/stand-ins.ts";
import {
  bookWords,
  type GapWords,
  missingVolumeCount,
} from "#lib/series-sections/book-number-words.ts";

function seriesOf(
  book: Pick<HistoryEntry, "series" | "seriesNumber" | "seriesTitle">,
): NamedSeries {
  return {
    id: book.series,
    localNumber: book.seriesNumber,
    title: book.seriesTitle,
    cover: null,
  };
}

export function bookStandIn(position: number): string {
  return m.stand_in_series_book({
    number: new Intl.NumberFormat(getLocale()).format(position),
  });
}

export function bookRunStandIn({ first, last }: NumberRange): string {
  return first === last
    ? bookStandIn(first)
    : m.stand_in_series_books({ first, last });
}

/** A book missing from the folder has no place among the library's books, so its stand-in has no number: a volume's own would repeat another cover's. */
export function missingBooksStandIn(missing: NumberRange): GapWords {
  const count = missingVolumeCount([missing]);
  return {
    title: m.stand_in_missing_books({ count }),
    label: m.stand_in_missing_books_label({ count }),
  };
}

export function standInBook(book: SeriesBook): SeriesBook {
  return {
    ...book,
    title: bookStandIn(book.position),
    ownTitle: null,
    kind: null,
  };
}

export function shownBookName(book: SeriesBook, isStandIn: boolean): string {
  return bookWords(isStandIn ? standInBook(book) : book);
}

export function shownVolumeName(
  {
    volume,
    firstPosition,
    bookCount,
  }: Pick<SeriesVolume, "volume" | "firstPosition" | "bookCount">,
  isStandIn: boolean,
): string {
  return isStandIn
    ? bookRunStandIn({
        first: firstPosition,
        last: firstPosition + bookCount - 1,
      })
    : m.series_volume({ number: volume });
}

/** Leaves the cover's path behind, so no picture of it is ever asked for. */
export function standInOverview(overview: SeriesOverview): SeriesOverview {
  return {
    ...overview,
    title: standInLook(overview).title,
    creators: overview.creators.map((creator) => ({
      ...creator,
      name: writerStandIn(creator.name),
    })),
    summary: overview.summary === null ? null : m.stand_in_summary(),
    tags: overview.tags.map((tag) => tagStandIn(tag)),
    cover: null,
    folder: overview.folder === null ? null : folderStandIn(overview.folder),
    folderPath: overview.folderPath.map((folder) => folderStandIn(folder)),
    upNext: overview.upNext === null ? null : standInBook(overview.upNext),
  };
}

export function standInVolume(volume: SeriesVolume): SeriesVolume {
  return {
    ...volume,
    folder: volume.folder === null ? null : folderStandIn(volume.folder),
    cover: null,
    upNext: volume.upNext === null ? null : standInBook(volume.upNext),
  };
}

export function standInOpenedBook(book: OpenedBook): OpenedBook {
  const neighbour = (
    beside: SeriesNeighbour | null,
    position: number,
  ): SeriesNeighbour | null =>
    beside === null
      ? null
      : {
          ...beside,
          title: bookStandIn(position),
          ownTitle: null,
          cover: null,
          kind: null,
          numbers: null,
        };
  return {
    ...book,
    title: bookStandIn(book.position),
    kind: null,
    numbers: null,
    seriesTitle: standInLook(seriesOf(book)).title,
    previous: neighbour(book.previous, book.position - 1),
    next: neighbour(book.next, book.position + 1),
  };
}

export function standInHistoryEntry(entry: HistoryEntry): HistoryEntry {
  return {
    ...entry,
    seriesTitle: standInLook(seriesOf(entry)).title,
    bookTitle: bookStandIn(entry.position),
    kind: null,
    numbers: null,
    cover: null,
  };
}

export function standInChapterHit(hit: ChapterHit): ChapterHit {
  return {
    ...hit,
    title: bookStandIn(hit.position),
    seriesTitle: standInLook(seriesOf(hit)).title,
    volume: null,
    cover: null,
  };
}

export function standInBookPlace(place: BookPlace): BookPlace {
  const series = seriesOf(place);
  return {
    ...place,
    title: m.stand_in_unnumbered_book({ series: standInLook(series).title }),
    kind: null,
    numbers: null,
    seriesTitle: standInLook(series).title,
  };
}
