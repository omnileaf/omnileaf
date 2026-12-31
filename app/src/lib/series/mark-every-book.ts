import type {
  ReadMark,
  SeriesBook,
  SeriesBookListing,
} from "#lib/ipc/bindings.ts";
import type { Notices } from "#lib/notices/notices.ts";

import { sayMarkFailed } from "./mark-failed-notice.ts";
import type { SeriesId } from "./series-id.ts";
import { seriesBookList } from "./series-books.svelte.ts";

type BookId = SeriesBook["id"];

export interface EveryBookMarking {
  readonly series: SeriesId;
  readonly listing: SeriesBookListing;
  readonly mark: (books: BookId[], read: ReadMark) => Promise<boolean>;
  readonly notices: Pick<Notices, "show">;
}

const STATE_ONCE_MARKED = {
  read: "read",
  unread: "notStarted",
} as const satisfies Record<ReadMark, SeriesBook["reading"]["state"]>;

export async function markEveryBook(
  { series, listing, mark, notices }: EveryBookMarking,
  read: ReadMark,
): Promise<void> {
  const every = seriesBookList(series, () => listing);
  await every.start();
  await every.loadAll();
  if (every.list.kind !== "loaded") {
    sayMarkFailed(notices);
    return;
  }
  const changing = every.list.items
    .filter((book) => book.reading.state !== STATE_ONCE_MARKED[read])
    .map((book) => book.id);
  if (changing.length > 0 && !(await mark(changing, read))) {
    sayMarkFailed(notices);
  }
}
