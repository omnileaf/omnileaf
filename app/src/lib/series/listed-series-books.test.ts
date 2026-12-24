import { expect, test } from "vitest";

import type { BooksShown } from "#lib/ipc/bindings.ts";

import { book } from "./book-fixture";
import { keptBooksReadTo } from "./listed-series-books.svelte";

const OPENED = book(2, { state: "started", page: 3 });
const READ = { state: "read" } as const;

function readIn(shown: BooksShown) {
  return keptBooksReadTo(
    {
      listing: "kept",
      shown,
      pages: { items: [book(1), OPENED, book(3)], next: null },
    },
    new Map([[OPENED.id, READ]]),
  ).pages.items;
}

test("says how far a book was read since its list was left", () => {
  expect(readIn("all")).toEqual([book(1), book(2, READ), book(3)]);
});

test("takes a book read since out of a list of unread ones", () => {
  expect(readIn("unread")).toEqual([book(1), book(3)]);
});
