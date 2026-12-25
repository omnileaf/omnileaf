import { untrack } from "svelte";

import type {
  BookReading,
  BooksShown,
  SeriesBookListing,
  SortDirection,
} from "#lib/ipc/bindings.ts";

import { readingReportsFor } from "#lib/reader/reading-report.ts";

import { isShownBy } from "./books-shown.ts";
import { type KeptBookPages, seriesBookList } from "./series-books.svelte.ts";
import type { SeriesId } from "./series-id";

type SeriesBookPages = ReturnType<typeof seriesBookList>;

function listingKey(listing: SeriesBookListing): string {
  return [
    listing.shown,
    listing.direction,
    listing.section,
    listing.volume,
  ].join(":");
}

/** A series' books as they were listed when its page was left. */
export interface KeptBooks {
  readonly listing: string;
  readonly shown: BooksShown;
  readonly pages: KeptBookPages;
}

/** Books read since leave a list of unread ones, as they will once it is read again. */
export function keptBooksReadTo(
  { listing, shown, pages }: KeptBooks,
  readings: ReadonlyMap<string, BookReading>,
): KeptBooks {
  return {
    listing,
    shown,
    pages: {
      ...pages,
      items: pages.items.flatMap((book) => {
        const reading = readings.get(book.id);
        if (reading === undefined) {
          return [book];
        }
        const readTo = { ...book, reading };
        return isShownBy(shown, readTo) ? [readTo] : [];
      }),
    },
  };
}

/** Svelte only lets the effect inside run when this is called while a component initialises. */
export function listedSeriesBooks(
  series: () => SeriesId | undefined,
  listing: () => SeriesBookListing,
  returnedTo?: KeptBooks,
): {
  readonly pages: SeriesBookPages | undefined;
  /** The order the books shown came in, which a newly chosen one replaces only along with them. */
  readonly shownDirection: SortDirection | undefined;
  startAgain(): void;
  kept(): KeptBooks | undefined;
} {
  let returning = returnedTo;
  const listedSeries = $derived(series());
  const key = $derived(listingKey(listing()));
  const pages = $derived(
    listedSeries === undefined
      ? undefined
      : seriesBookList(
          listedSeries,
          listing,
          untrack(() =>
            returning?.listing === key ? returning.pages : undefined,
          ),
        ),
  );
  const shownDirection = $derived(
    pages?.list.kind === "loaded"
      ? untrack(() => listing().direction)
      : undefined,
  );
  let startedFor: string | undefined;

  /** The book just closed may not be saved yet, and would be listed as it was before. */
  async function loadOnceSaved(list: SeriesBookPages): Promise<void> {
    await readingReportsFor(document).settled;
    if (pages === list) {
      await list.load();
    }
  }

  $effect(() => {
    const list = pages;
    const startingFor = key;
    untrack(() => {
      const isReturn = returning?.listing === startingFor;
      startedFor = startingFor;
      if (list !== undefined) {
        returning = undefined;
        void (isReturn ? loadOnceSaved(list) : list.start());
      }
    });
  });

  return {
    get pages() {
      return pages;
    },
    get shownDirection() {
      return shownDirection;
    },
    startAgain() {
      if (key === startedFor) {
        void pages?.start();
      }
    },
    kept() {
      const shown =
        pages?.list.kind === "loaded"
          ? pages.pagesThroughShown(pages.list.items.length)
          : undefined;
      return shown === undefined
        ? undefined
        : { listing: key, shown: listing().shown, pages: shown };
    },
  };
}
