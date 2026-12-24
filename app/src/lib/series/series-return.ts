import { createContext } from "svelte";

import type { NavigationType } from "$app/navigation";
import type {
  AdultTreatment,
  BookReading,
  SeriesOverview,
} from "#lib/ipc/bindings.ts";

import type { KeptBooks } from "./listed-series-books.svelte";
import type { SeriesShown } from "./series-overview";
import type { SeriesView } from "./series-view.svelte";

export type FoundSeries = Extract<SeriesShown, { kind: "found" }>;

export interface SeriesScreen {
  readonly shown: FoundSeries;
  readonly books: KeptBooks | undefined;
  readonly view: SeriesView;
  readonly adultTreatment: AdultTreatment | undefined;
  readonly keepsDetailEdits: boolean;
  readonly keepsLabels: boolean;
}

export type BooksLeft = ReadonlyMap<string, BookReading>;

export interface ReturnedSeries extends SeriesScreen {
  /** How far each book opened since was read. */
  readonly booksLeft: BooksLeft;
}

export type ReadOverview = (
  series: SeriesOverview["id"],
) => Promise<SeriesOverview | undefined>;

/** Keeps what the series page last left for a book was showing, so coming back draws it at once while it is read again. */
export class SeriesReturn {
  #left: SeriesScreen | undefined;
  #booksLeft = new Map<string, BookReading>();

  keep(screen: SeriesScreen): void {
    this.#left = screen;
    this.#booksLeft = new Map();
  }

  bookLeft(book: string, reading: BookReading | undefined): void {
    if (this.#left !== undefined && reading !== undefined) {
      this.#booksLeft.set(book, reading);
    }
  }

  take(
    type: NavigationType | null | undefined,
    id: string,
  ): ReturnedSeries | undefined {
    const left = this.#left;
    const booksLeft = this.#booksLeft;
    this.forget();
    return type === "popstate" && left?.shown.overview.id === id
      ? { ...left, booksLeft }
      : undefined;
  }

  forget(): void {
    this.#left = undefined;
    this.#booksLeft = new Map();
  }

  /** Reading a book changes the library too, so only a series that is gone or holds other books than it did is forgotten. */
  async forgetIfChanged(read: ReadOverview): Promise<void> {
    const left = this.#left;
    if (left === undefined) {
      return;
    }
    const { id, bookCount } = left.shown.overview;
    const now = await read(id);
    if (this.#left === left && now?.bookCount !== bookCount) {
      this.forget();
    }
  }
}

export const [getSeriesReturn, setSeriesReturn] = createContext<SeriesReturn>();
