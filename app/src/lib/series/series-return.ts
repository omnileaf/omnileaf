import type { NavigationType } from "$app/navigation";
import type {
  AdultTreatment,
  BookReading,
  SeriesOverview,
  SeriesVolume,
} from "#lib/ipc/bindings.ts";
import { type BooksLeft, ScreenReturn } from "#lib/navigation/screen-return.ts";
import type { ListingChange } from "#lib/series-sections/section-listing.ts";

import type { FoundBook } from "./found-book.ts";
import type { KeptBooks } from "./listed-series-books.svelte";
import type { SeriesShown } from "./series-overview";
import type { SeriesView } from "./series-view.svelte";

export type FoundSeries = Extract<SeriesShown, { kind: "found" }>;

export interface SeriesScreen {
  readonly shown: FoundSeries;
  readonly books: KeptBooks | undefined;
  readonly view: SeriesView;
  /** The book opened from a search that is closed on the way back. */
  readonly foundBook: FoundBook | undefined;
  readonly adultTreatment: AdultTreatment | undefined;
  readonly keepsDetailEdits: boolean;
  readonly keepsLabels: boolean;
}

export interface ReturnedSeries extends SeriesScreen {
  /** How far each book opened since was read. */
  readonly booksLeft: BooksLeft;
}

/** A volume's page as it was left. */
export interface KeptVolume {
  readonly overview: SeriesOverview;
  readonly volume: SeriesVolume;
  readonly books: KeptBooks;
  readonly chosen: ListingChange;
  readonly view: SeriesView;
  readonly foundBook: FoundBook | undefined;
}

export function volumeKey(
  series: SeriesOverview["id"],
  volume: number,
): string {
  return `${series}:${String(volume)}`;
}

export type ReadOverview = (
  series: SeriesOverview["id"],
) => Promise<SeriesOverview | undefined>;

/** Keeps what the series page last left for a book was showing. */
export class SeriesReturn {
  readonly #left = new ScreenReturn<SeriesScreen>();

  keep(screen: SeriesScreen): void {
    this.#left.keep(screen.shown.overview.id, screen);
  }

  bookLeft(book: string, reading: BookReading | undefined): void {
    this.#left.bookLeft(book, reading);
  }

  take(
    type: NavigationType | null | undefined,
    id: string,
  ): ReturnedSeries | undefined {
    const returned = this.#left.take(type, id);
    return returned === undefined
      ? undefined
      : { ...returned.screen, booksLeft: returned.booksLeft };
  }

  forget(): void {
    this.#left.forget();
  }

  /** Reading a book changes the library too, so only a series that is gone or holds other books than it did is forgotten. */
  forgetIfChanged(read: ReadOverview): Promise<void> {
    return this.#left.forgetUnless(async ({ shown }) => {
      const now = await read(shown.overview.id);
      return now?.bookCount === shown.overview.bookCount;
    });
  }
}
