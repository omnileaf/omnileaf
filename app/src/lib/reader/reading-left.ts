import type { BookReading, ReadingArrival } from "#lib/ipc/bindings.ts";

import type { ReadingReport } from "./reading-report";

export interface LeavingBook {
  readonly openedAs: BookReading;
  readonly arrival: ReadingArrival;
  readonly pageCount: number;
  readonly report: Pick<
    ReadingReport,
    "lastPage" | "hasTurnedPage" | "hasTurnedPastEnd"
  >;
  readonly isMarkedRead: boolean;
}

function hadNoPage(reading: BookReading): boolean {
  return (
    reading.state === "notStarted" ||
    (reading.state === "started" && reading.page === null)
  );
}

/** How far a book has been read as the reader leaves it, by the core's own rules, or nothing when leaving changes nothing. */
export function readingLeft({
  openedAs,
  arrival,
  pageCount,
  report,
  isMarkedRead,
}: LeavingBook): BookReading | undefined {
  const page = report.lastPage;
  if (isMarkedRead) {
    return { state: "read" };
  }
  if (page === undefined) {
    return undefined;
  }
  const isOnLastPage = page === pageCount - 1;
  if (report.hasTurnedPage) {
    return isOnLastPage
      ? { state: "read" }
      : { state: "started", page: page + 1 };
  }
  return isOnLastPage &&
    arrival === "opened" &&
    (hadNoPage(openedAs) || report.hasTurnedPastEnd)
    ? { state: "read" }
    : undefined;
}
