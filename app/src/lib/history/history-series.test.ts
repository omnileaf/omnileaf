import { expect, test } from "vitest";

import type { HistoryEntry } from "#lib/ipc/bindings.ts";
import { bookIdIn } from "#lib/reader/opened-book.ts";
import { seriesIdIn } from "#lib/series/series-id.ts";

import { historySeries } from "./history-series.ts";

function readOn(
  bookNumber: number,
  seriesNumber: number,
  day: number,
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
    startedAtMs: 0,
    utcOffsetMinutes: 0,
    readSeconds: 60,
    readTo: { state: "end" },
    reading: { state: "read" },
    day: { day, readSeconds: 60 },
  };
}

test("collects the day's books by series identity in newest-first history", () => {
  const latest = readOn(1, 1, 20);
  const other = readOn(2, 2, 20);
  const older = readOn(3, 1, 20);
  const yesterday = readOn(4, 1, 19);

  const rows = historySeries([latest, other, older, yesterday]);

  expect(rows.map(({ latest, entries }) => [latest, entries])).toEqual([
    [latest, [latest, older]],
    [other, [other]],
    [yesterday, [yesterday]],
  ]);
  expect(new Set(rows.map(({ key }) => key)).size).toBe(3);
  expect(historySeries([latest]).map(({ key }) => key)).toEqual([rows[0]?.key]);
});
