import { createContext } from "svelte";

import { stillListsAll } from "#lib/history/held-history.ts";
import type { KeptHistoryScreen } from "#lib/history/history-list.svelte.ts";
import type {
  BookReading,
  commands as coreCommands,
} from "#lib/ipc/bindings.ts";
import { type KeptSearch, withoutAnswer } from "#lib/search/kept-search.ts";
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

/** What each screen that lists books was showing when it was left for the reader, and Search also when it was left for a series. */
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

  /** Forgets every way back but the one to a Search still behind the screen arrived at. */
  arrived({ isSearchBehind }: { readonly isSearchBehind: boolean }): void {
    this.series.forget();
    this.volume.forget();
    this.history.forget();
    if (!isSearchBehind) {
      this.search.forget();
    }
  }

  /** Lets go of what a search found but not of its words, as when a series was marked 18+ and its cover may no longer be shown. */
  forgetFound(): void {
    this.search.revise(withoutAnswer);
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
      this.volume.forgetUnless(async ({ overview, volume }) => {
        const read = await reads.seriesVolume(overview.id, volume.volume);
        return (
          read.status === "ok" && read.data?.bookCount === volume.bookCount
        );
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
      this.search.forgetUnless(
        async ({ search, answer }) => {
          if (answer === undefined) {
            return true;
          }
          const { count, chapters } = answer;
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
        },
        () => {
          this.forgetFound();
        },
      ),
    ]);
  }
}

const returnsByDocument = new WeakMap<Document, ReaderReturns>();

/** The ways back of the app shown in `document`, for a page's load and other code outside its components. */
export function readerReturnsFor(document: Document): ReaderReturns {
  const returns = returnsByDocument.get(document) ?? new ReaderReturns();
  returnsByDocument.set(document, returns);
  return returns;
}

export const [getReaderReturns, setReaderReturns] =
  createContext<ReaderReturns>();
