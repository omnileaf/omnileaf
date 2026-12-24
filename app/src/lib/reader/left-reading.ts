import type { BookId } from "./opened-book.ts";

/** A book the reader read on in before going back to its series, with whether that was saved. */
export interface LeftReading {
  readonly book: BookId;
  readonly hasFinished: boolean;
  readonly reported: Promise<boolean>;
}

export const leftReading = new WeakMap<Promise<void>, LeftReading>();
