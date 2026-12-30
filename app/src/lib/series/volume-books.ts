import type { SeriesBook } from "#lib/ipc/bindings.ts";

import { EVERY_BOOK_IN_ORDER } from "./book-listing.ts";
import type { SeriesId } from "./series-id.ts";
import { seriesBookList } from "./series-books.svelte.ts";

/** Reads every book filed in a volume, whatever the page lists meanwhile, or returns nothing when they can't all be read. */
export async function booksFiledIn(
  series: SeriesId,
  volume: number,
): Promise<readonly SeriesBook[] | undefined> {
  const filed = seriesBookList(series, () => ({
    ...EVERY_BOOK_IN_ORDER,
    volume,
  }));
  await filed.start();
  await filed.loadAll();
  return filed.list.kind === "loaded" ? filed.list.items : undefined;
}
