import type { BookId } from "./opened-book.ts";

export interface FinishedReading {
  readonly book: BookId;
  readonly reported: Promise<boolean>;
}

export const finishedReading = new WeakMap<Promise<void>, FinishedReading>();
