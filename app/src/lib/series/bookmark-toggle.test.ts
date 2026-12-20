import { expect, test } from "vitest";

import { book } from "./book-fixture";
import { bookmarkToggleOf } from "./bookmark-toggle";

const bookmarked = (position: number) => ({
  ...book(position),
  isBookmarked: true,
});
const laterPageBookmarked = (position: number) => {
  const laterOnly = { ...book(position), isBookmarked: true };
  return { ...laterOnly, isFirstPageBookmarked: false };
};
const plain = (position: number) => book(position);
const idOf = (position: number) => book(position).id;

test("bookmarks only the books with no bookmark when some have none", () => {
  expect(bookmarkToggleOf([bookmarked(1), plain(2), plain(3)])).toEqual({
    isBookmarking: true,
    books: [idOf(2), idOf(3)],
  });
});

test("removes every bookmark once every book has one", () => {
  expect(bookmarkToggleOf([bookmarked(1), bookmarked(2)])).toEqual({
    isBookmarking: false,
    books: [idOf(1), idOf(2)],
  });
});

test("counts a book bookmarked on a later page as bookmarked", () => {
  expect(bookmarkToggleOf([laterPageBookmarked(1)])).toEqual({
    isBookmarking: false,
    books: [idOf(1)],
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
