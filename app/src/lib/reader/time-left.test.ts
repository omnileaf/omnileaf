import { expect, test } from "vitest";

import type { BookKind } from "#lib/ipc/bindings.ts";

import { timeLeftWords } from "./time-left.ts";

const BOOKS: readonly (BookKind | null)[] = [null, "volume", "special"];

const SECONDS_A_MINUTE = 60;
const SECONDS_AN_HOUR = 3600;

test("says the time left in a volume, a special or a book with no kind is the book's", () => {
  expect(
    BOOKS.map((kind) => timeLeftWords(4 * SECONDS_A_MINUTE, kind)),
  ).toEqual([
    "About 4 min left in this book",
    "About 4 min left in this book",
    "About 4 min left in this book",
  ]);
});

test("says the time left in a chapter is the chapter's, in every form", () => {
  expect(
    [
      10,
      4 * SECONDS_A_MINUTE,
      2 * SECONDS_AN_HOUR,
      2 * SECONDS_AN_HOUR + 10 * SECONDS_A_MINUTE,
    ].map((seconds) => timeLeftWords(seconds, "chapter")),
  ).toEqual([
    "Less than a minute left in this chapter",
    "About 4 min left in this chapter",
    "About 2 h left in this chapter",
    "About 2 h 10 min left in this chapter",
  ]);
});

test("says the time left in a book in every form", () => {
  expect(
    [10, 2 * SECONDS_AN_HOUR, 2 * SECONDS_AN_HOUR + 10 * SECONDS_A_MINUTE].map(
      (seconds) => timeLeftWords(seconds, "volume"),
    ),
  ).toEqual([
    "Less than a minute left in this book",
    "About 2 h left in this book",
    "About 2 h 10 min left in this book",
  ]);
});
