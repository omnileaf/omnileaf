import { expect, test } from "vitest";

import { book } from "./book-fixture";
import { bookmarkToggleOf } from "./bookmark-toggle";

const bookmarked = (position: number) => ({
  ...book(position),
  isFirstPageBookmarked: true,
});
const plain = (position: number) => book(position);
const idOf = (position: number) => book(position).id;

test("bookmarks only the books not yet bookmarked when some are", () => {
  expect(bookmarkToggleOf([bookmarked(1), plain(2), plain(3)])).toEqual({
    isBookmarking: true,
    books: [idOf(2), idOf(3)],
  });
});

test("removes every bookmark once every book is bookmarked", () => {
  expect(bookmarkToggleOf([bookmarked(1), bookmarked(2)])).toEqual({
    isBookmarking: false,
    books: [idOf(1), idOf(2)],
  });
});

test("toggles one book's bookmark", () => {
  expect([
    bookmarkToggleOf([plain(1)]),
    bookmarkToggleOf([bookmarked(1)]),
  ]).toEqual([
    { isBookmarking: true, books: [idOf(1)] },
    { isBookmarking: false, books: [idOf(1)] },
  ]);
});

test("offers to bookmark when nothing is picked", () => {
  expect(bookmarkToggleOf([])).toEqual({ isBookmarking: true, books: [] });
});
