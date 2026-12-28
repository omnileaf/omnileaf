import type { HistoryEntry } from "#lib/ipc/bindings.ts";
import { bookIdIn } from "#lib/reader/opened-book.ts";
import { seriesIdIn } from "#lib/series/series-id.ts";

export function readOn(
  bookNumber: number,
  seriesNumber: number,
  day: number,
  startedAtMs = 0,
): HistoryEntry {
  const book = bookIdIn(
    `0190a3e4-0000-8000-8000-${String(bookNumber).padStart(12, "0")}`,
  );
  const series = seriesIdIn(
    `0190a3e4-0000-8000-8001-${String(seriesNumber).padStart(12, "0")}`,
  );
  if (book === undefined || series === undefined) {
    throw new Error("Invalid History fixture ID");
  }
  return {
    book,
    series,
    seriesNumber,
    seriesTitle: "Same title",
    bookTitle: `Volume ${String(bookNumber)}`,
    kind: null,
    numbers: null,
    position: bookNumber,
    cover: null,
    startedAtMs,
    utcOffsetMinutes: 0,
    readSeconds: 60,
    readTo: { state: "end" },
    reading: { state: "read" },
    day: { day, readSeconds: 60 },
  };
}
