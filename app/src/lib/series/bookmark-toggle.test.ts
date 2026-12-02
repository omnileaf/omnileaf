import { expect, test } from "vitest";

import { bookmarkToggleOf } from "./bookmark-toggle";

const bookmarked = (id: string) => ({ id, isFirstPageBookmarked: true });
const plain = (id: string) => ({ id, isFirstPageBookmarked: false });

test("bookmarks only the books not yet bookmarked when some are", () => {
  expect(bookmarkToggleOf([bookmarked("a"), plain("b"), plain("c")])).toEqual(
    { isBookmarking: true, books: ["b", "c"] },
  );
});

test("removes every bookmark once every book is bookmarked", () => {
  expect(bookmarkToggleOf([bookmarked("a"), bookmarked("b")])).toEqual({
    isBookmarking: false,
    books: ["a", "b"],
  });
});

test("toggles one book's bookmark", () => {
  expect(
    [bookmarkToggleOf([plain("a")]), bookmarkToggleOf([bookmarked("a")])],
  ).toEqual([
    { isBookmarking: true, books: ["a"] },
    { isBookmarking: false, books: ["a"] },
  ]);
});

test("offers to bookmark when nothing is picked", () => {
  expect(bookmarkToggleOf([])).toEqual({ isBookmarking: true, books: [] });
});
