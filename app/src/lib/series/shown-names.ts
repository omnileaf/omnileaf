import type {
  BookPlace,
  HistoryEntry,
  OpenedBook,
  SeriesNeighbour,
} from "#lib/ipc/bindings.ts";
import { bookWords } from "#lib/series-sections/book-number-words.ts";

import { standInHistoryEntry, standInOpenedBook } from "./series-stand-ins.ts";

function neighbourByNumber(
  neighbour: SeriesNeighbour | null,
): SeriesNeighbour | null {
  return neighbour === null
    ? null
    : { ...neighbour, title: bookWords(neighbour) };
}

export function shownOpenedBook(
  book: OpenedBook,
  usesStandIns: boolean,
): OpenedBook {
  return usesStandIns
    ? standInOpenedBook(book)
    : {
        ...book,
        title: bookWords(book),
        previous: neighbourByNumber(book.previous),
        next: neighbourByNumber(book.next),
      };
}

export function shownHistoryEntry(
  entry: HistoryEntry,
  usesStandIns: boolean,
): HistoryEntry {
  return usesStandIns
    ? standInHistoryEntry(entry)
    : { ...entry, bookTitle: bookWords({ ...entry, title: entry.bookTitle }) };
}

export function bookPlaceByNumber(place: BookPlace): BookPlace {
  return { ...place, title: bookWords(place) };
}
