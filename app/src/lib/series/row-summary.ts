import type { SeriesBook } from "#lib/ipc/bindings.ts";
import { isIpad } from "#lib/page/breakpoints.ts";
import { volumeWords } from "#lib/series-sections/book-number-words.ts";

import { bookSummary } from "./book-reading";

/** An iPad lists the chapters filed in a volume under Volumes, so their rows say which one. */
export function rowSummary(book: SeriesBook): string {
  const place = isIpad() ? volumeWords(book) : undefined;
  return place === undefined
    ? bookSummary(book)
    : `${place} · ${bookSummary(book)}`;
}
