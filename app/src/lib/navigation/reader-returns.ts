import { createContext } from "svelte";

import { stillListsAll } from "#lib/history/held-history.ts";
import type { KeptHistoryScreen } from "#lib/history/history-list.svelte.ts";
import type {
  BookReading,
  commands as coreCommands,
} from "#lib/ipc/bindings.ts";
import type { KeptSearch } from "#lib/search/kept-search.ts";
import { type KeptVolume, SeriesReturn } from "#lib/series/series-return.ts";

import { ScreenReturn } from "./screen-return.ts";

type LibraryReads = Pick<
  typeof coreCommands,
  | "librarySearchChapters"
  | "librarySearchCount"
  | "readingHistory"
  | "seriesOverview"
  | "seriesVolume"
>;

/** What each screen that lists books was showing when it was left for the reader. */
export class ReaderReturns {
  readonly series = new SeriesReturn();
  readonly volume = new ScreenReturn<KeptVolume>();
  readonly history = new ScreenReturn<KeptHistoryScreen>();
  readonly search = new ScreenReturn<KeptSearch>();

  bookLeft(book: string, reading: BookReading | undefined): void {
    for (const screen of [
      this.series,
      this.volume,
      this.history,
      this.search,
    ]) {
      screen.bookLeft(book, reading);
    }
  }

  forget(): void {
    this.series.forget();
    this.forgetLists();
  }

  /** Forgets the lists kept as the core worded them, which Screenshot mode changes as it turns on or off. */
  forgetLists(): void {
    this.volume.forget();
    this.history.forget();
    this.search.forget();
  }

  /** Reading a book changes the library too, so only a screen that would list other books than it did is forgotten. */
  async forgetIfChanged(reads: LibraryReads): Promise<void> {
    await Promise.all([
      this.series.forgetIfChanged(async (series) => {
        const read = await reads.seriesOverview(series);
        return read.status === "ok" ? read.data : undefined;
      }),
      this.volume.forgetUnless(async ({ series, volume, bookCount }) => {
        const read = await reads.seriesVolume(series, volume);
        return read.status === "ok" && read.data?.bookCount === bookCount;
      }),
      this.history.forgetUnless(({ matching, pages }) =>
        stillListsAll(pages.items, async (after) => {
          const read = await reads.readingHistory(after, {
            kind: "books",
            matching,
          });
          return read.status === "ok" ? read.data : undefined;
        }),
      ),
      this.search.forgetUnless(async ({ search, count, chapters }) => {
        const [series, titles] = await Promise.all([
          reads.librarySearchCount(search),
          chapters === undefined
            ? undefined
            : reads.librarySearchChapters(search, null),
        ]);
        return (
          series.status === "ok" &&
          series.data === count &&
          (titles === undefined ||
            (titles.status === "ok" && titles.data.count === chapters?.total))
        );
      }),
    ]);
  }
}

export const [getReaderReturns, setReaderReturns] =
  createContext<ReaderReturns>();
