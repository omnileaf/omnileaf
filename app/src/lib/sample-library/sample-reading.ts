import type { ReadingArrival } from "#lib/ipc/bindings.ts";

import type { SampleReading } from "./sample-library.ts";

interface Place {
  readonly page: number;
  readonly isLook: boolean;
}

function isLastPage(page: number, pageCount: number): boolean {
  return page + 1 >= pageCount;
}

function readingAt(page: number, pageCount: number): SampleReading {
  return isLastPage(page, pageCount)
    ? { state: "read" }
    : { state: "started", page: page + 1 };
}

export class SampleReadingProgress {
  readonly #places = new Map<string, Place>();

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
    return isFirstViewTheLast ? readingAt(page, pageCount) : undefined;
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
    return readingAt(page, pageCount);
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
    return readingAt(place.page, pageCount);
  }

  closed(book: string): void {
    this.#places.delete(book);
  }
}
