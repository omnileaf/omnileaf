import type { ReadingArrival } from "#lib/ipc/bindings.ts";

import type { SampleReading } from "./sample-library.ts";

interface Place {
  readonly page: number;
  readonly isLook: boolean;
}

function isLastPage(page: number, pageCount: number): boolean {
  return page + 1 >= pageCount;
}

export class SampleReadingProgress {
  readonly #places = new Map<string, Place>();
  readonly #kept = new Map<string, number>();

  restored(
    book: string,
    page: number,
    arrival: ReadingArrival,
    { pageCount, reading }: { pageCount: number; reading: SampleReading },
  ): SampleReading | undefined {
    const isLook = arrival === "pagedBackInto";
    this.#places.set(book, { page, isLook });
    const isFirstViewTheLast =
      !isLook && reading.state === "notStarted" && isLastPage(page, pageCount);
    return isFirstViewTheLast ? this.#keep(book, page, pageCount) : undefined;
  }

  shown(
    book: string,
    page: number,
    pageCount: number,
  ): SampleReading | undefined {
    const place = this.#places.get(book);
    if (place === undefined || place.page === page) {
      return undefined;
    }
    this.#places.set(book, { page, isLook: false });
    return this.#keep(book, page, pageCount);
  }

  turnedPastEnd(book: string, pageCount: number): SampleReading | undefined {
    const place = this.#places.get(book);
    if (
      place === undefined ||
      place.isLook ||
      !isLastPage(place.page, pageCount)
    ) {
      return undefined;
    }
    return this.#keep(book, place.page, pageCount);
  }

  closed(book: string): void {
    this.#places.delete(book);
  }

  markedRead(book: string, reading: SampleReading): SampleReading {
    if (reading.state === "started" && !this.#kept.has(book)) {
      this.#kept.set(book, reading.page - 1);
    }
    return { state: "read" };
  }

  markedUnread(book: string): SampleReading | undefined {
    const page = this.#kept.get(book);
    return page === undefined
      ? undefined
      : { state: "started", page: page + 1 };
  }

  #keep(book: string, page: number, pageCount: number): SampleReading {
    this.#kept.set(book, page);
    return isLastPage(page, pageCount)
      ? { state: "read" }
      : { state: "started", page: page + 1 };
  }
}
