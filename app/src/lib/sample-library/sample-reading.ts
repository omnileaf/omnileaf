import type { SampleReading } from "./sample-library.ts";

function isLastPage(page: number, pageCount: number): boolean {
  return page + 1 >= pageCount;
}

export function readingRestoredOn(
  page: number,
  pageCount: number,
  reading: SampleReading,
): SampleReading {
  return isLastPage(page, pageCount) ? { state: "read" } : reading;
}

export function readingShownOn(page: number, pageCount: number): SampleReading {
  return isLastPage(page, pageCount)
    ? { state: "read" }
    : { state: "started", page: page + 1 };
}
