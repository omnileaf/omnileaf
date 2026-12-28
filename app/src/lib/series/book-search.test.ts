import { expect, test } from "vitest";

import { booksMatching } from "./book-search";

const titleOf = ({ title }: { readonly title: string }) => [title];

function book(title: string): { readonly title: string } {
  return { title };
}

const BOOKS = [
  book("The Harbour Gate"),
  book("Low Tide"),
  book("Paper Shades"),
];

test("keeps the books whose titles hold the search, whatever its case", () => {
  expect(
    booksMatching(BOOKS, titleOf, "TIDE", "en").map(({ title }) => title),
  ).toEqual(["Low Tide"]);
});

test("keeps every book while the search is blank", () => {
  expect(booksMatching(BOOKS, titleOf, "  ", "en")).toEqual(BOOKS);
});

test("ignores the spaces around a search", () => {
  expect(
    booksMatching(BOOKS, titleOf, " paper ", "en").map(({ title }) => title),
  ).toEqual(["Paper Shades"]);
});

test("keeps a book when any of its names holds the search", () => {
  const namesOf = ({ title }: { readonly title: string }) => [
    "Volume 3",
    title,
  ];
  expect(booksMatching([book("s01 v03")], namesOf, "volume 3", "en")).toEqual([
    book("s01 v03"),
  ]);
  expect(booksMatching([book("s01 v03")], namesOf, "V03", "en")).toEqual([
    book("s01 v03"),
  ]);
  expect(booksMatching([book("s01 v03")], namesOf, "v04", "en")).toEqual([]);
});
