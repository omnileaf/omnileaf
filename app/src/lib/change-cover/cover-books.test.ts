import { expect, test } from "vitest";

import { book } from "#lib/series/book-fixture.ts";

import { coverBookState, underHeadings } from "./cover-books.ts";

test("names each section once, above the first of its books", () => {
  const items = underHeadings([
    { ...book(1), section: "volumes" },
    { ...book(2), section: null },
    { ...book(3), section: "chapters" },
    { ...book(4), section: "chapters" },
  ]);

  expect(
    items.map((item) =>
      item.kind === "heading" ? item.section : item.book.position,
    ),
  ).toEqual(["volumes", 1, 2, "chapters", 3, 4]);
});

test("says how many pages a book has while they can be shown", () => {
  expect(coverBookState({ ...book(1), pageCount: 188 }, [])).toEqual({
    line: "188 pages",
    canChoose: true,
  });
  expect(coverBookState({ ...book(1), pageCount: null }, [])).toEqual({
    line: undefined,
    canChoose: true,
  });
});

test("says why a book's pages can't be shown", () => {
  const away = book(1);

  expect([
    coverBookState({ ...book(1), file: { kind: "notConnected" } }, []),
    coverBookState({ ...book(1), file: { kind: "missing" } }, []),
    coverBookState(away, [away.id]),
  ]).toEqual([
    { line: "Not connected", canChoose: false },
    { line: "File missing: moved or deleted", canChoose: false },
    { line: "Not connected", canChoose: false },
  ]);
});
