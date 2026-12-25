import { expect, test } from "vitest";

import type { BookPlace } from "#lib/ipc/bindings.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

import { bookIdIn } from "./opened-book.ts";
import { shownByNumber, standInShown } from "./stand-in-shown.ts";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a1" as SeriesId;
const REAL_NAMES = ["Sample Series 01", "Sample Series 01 v02"];

function place(): BookPlace {
  const book = bookIdIn("0190a3e4-0000-8000-8000-0000000000b1");
  if (book === undefined) {
    throw new Error("a sample book needs an id's shape");
  }
  return {
    id: book,
    title: "Sample Series 01 v02",
    kind: null,
    numbers: null,
    series: SERIES,
    seriesNumber: 1,
    seriesTitle: "Sample Series 01",
    isInLibrary: true,
  };
}

test("names an unsupported file's book, series and file by stand-ins, the file without its extension", () => {
  const shown = standInShown({
    kind: "unsupported",
    place: place(),
    file: { name: "Sample Series 01 v02.cbr", fileType: "cbr" },
  });

  const words = JSON.stringify(shown);

  for (const name of REAL_NAMES) {
    expect(words).not.toContain(name);
  }
  expect(shown.kind === "unsupported" && shown.file).toEqual({
    name: "File",
    fileType: "cbr",
  });
});

test("names an unreadable book's place by stand-ins", () => {
  const words = JSON.stringify(
    standInShown({ kind: "unreadable", place: place() }),
  );

  for (const name of REAL_NAMES) {
    expect(words).not.toContain(name);
  }
});

test("keeps a book the library doesn't hold without a place", () => {
  expect(standInShown({ kind: "missing", place: null })).toEqual({
    kind: "missing",
    place: null,
  });
});

const VOLUME_TWO = {
  kind: "volume",
  numbers: { first: 2, last: 2 },
} as const;

test("names the place of a book that didn't open by its number", () => {
  const shown = shownByNumber({
    kind: "unreadable",
    place: { ...place(), ...VOLUME_TWO },
  });

  expect(shown.kind === "unreadable" && shown.place).toMatchObject({
    title: "Volume 2",
    seriesTitle: "Sample Series 01",
  });
});

test("keeps the file's own name beside the number of a book this version can't open", () => {
  const file = { name: "Sample Series 01 v02.cbr", fileType: "cbr" } as const;
  const shown = shownByNumber({
    kind: "unsupported",
    place: { ...place(), ...VOLUME_TWO },
    file,
  });

  expect(shown).toMatchObject({ place: { title: "Volume 2" }, file });
});

test("keeps the name of a book without a number and of one the library doesn't hold", () => {
  expect(shownByNumber({ kind: "missing", place: place() })).toEqual({
    kind: "missing",
    place: place(),
  });
  expect(shownByNumber({ kind: "missing", place: null })).toEqual({
    kind: "missing",
    place: null,
  });
});
