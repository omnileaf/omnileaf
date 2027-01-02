import { expect, test } from "vitest";

import {
  chaptersOnlyHeading,
  seriesBooksHeading,
  volumeBooksHeading,
  volumeCountLine,
} from "./books-heading.ts";

test("heads a series' books with their count and how many are read", () => {
  const heading = seriesBooksHeading({
    bookCount: 12,
    readCount: 9,
    bookmarkCount: 0,
  });

  expect(heading).toEqual({ title: "12 books", line: "9 read" });
});

test("adds how many of a series' books are bookmarked once any are", () => {
  const heading = seriesBooksHeading({
    bookCount: 1,
    readCount: 0,
    bookmarkCount: 2,
  });

  expect(heading).toEqual({ title: "1 book", line: "0 read · 2 bookmarked" });
});

test("heads a volume's chapters with a note that they're in its folder", () => {
  const heading = volumeBooksHeading({
    bookCount: 8,
    readCount: 2,
    folder: "Volume 03",
  });

  expect(heading).toEqual({
    title: "8 chapters",
    line: "In this volume’s folder",
  });
});

test("heads with how many are read the chapters of a volume their file names number", () => {
  const heading = volumeBooksHeading({
    bookCount: 4,
    readCount: 1,
    folder: null,
  });

  expect(heading).toEqual({ title: "4 chapters", line: "1 read" });
});

test("counts a volume's chapters and those read on one line", () => {
  expect(volumeCountLine({ bookCount: 8, readCount: 2 })).toBe(
    "8 chapters · 2 read",
  );
});

test("heads a series of chapters alone with their count, newest first", () => {
  const heading = chaptersOnlyHeading(
    { bookCount: 142, chapterCount: 142, readCount: 137, bookmarkCount: 0 },
    "descending",
  );

  expect(heading).toEqual({
    title: "142 chapters",
    line: "Newest first · 137 read",
  });
});

test("keeps the bookmarks in a chapters heading once any are", () => {
  const heading = chaptersOnlyHeading(
    { bookCount: 154, chapterCount: 154, readCount: 147, bookmarkCount: 1 },
    "descending",
  );

  expect(heading.line).toBe("Newest first · 147 read · 1 bookmarked");
});

test("leaves the order out of a chapters heading in reading order", () => {
  const heading = chaptersOnlyHeading(
    { bookCount: 12, chapterCount: 12, readCount: 11, bookmarkCount: 0 },
    "ascending",
  );

  expect(heading).toEqual({ title: "12 chapters", line: "11 read" });
});

test("counts every book when some aren't numbered yet, so the read count is over the same books", () => {
  const heading = chaptersOnlyHeading(
    { bookCount: 142, chapterCount: 140, readCount: 142, bookmarkCount: 0 },
    "descending",
  );

  expect(heading).toEqual({
    title: "142 books",
    line: "Newest first · 142 read",
  });
});
