import { expect, test } from "vitest";

import {
  chapterCountOf,
  isFiledInVolume,
  lastVolume,
  missingVolumes,
  numberingOf,
  sectionsOf,
  volumeCountOf,
  volumesReadOf,
} from "./sample-numbers.ts";

test("merges the volumes missing up to the highest into runs", () => {
  const books = [3, 5, 9].map((number) =>
    numberingOf(`Volume ${String(number)}`),
  );

  expect(missingVolumes(books)).toEqual([
    { first: 1, last: 2 },
    { first: 4, last: 4 },
    { first: 6, last: 8 },
  ]);
});

test("does not call whole volumes covered by a fractional range missing", () => {
  const books = [
    { ...numberingOf("Volume 1"), numbers: { first: 1.5, last: 4.5 } },
    numberingOf("Volume 6"),
  ];

  expect(missingVolumes(books)).toEqual([
    { first: 1, last: 1 },
    { first: 5, last: 5 },
  ]);
});

test("counts the books in each section a series' books fall in, and those read, in reading order", () => {
  const books = [
    ["Chapter 2", true],
    ["Sketches", false],
    ["Volume 1", false],
    ["Chapter 3", false],
  ] as const;
  const read = books.map(([title, isRead]) => ({
    numbering: numberingOf(title),
    isRead,
  }));

  expect(sectionsOf(read)).toEqual([
    { section: "volumes", bookCount: 1, readCount: 0 },
    { section: "chapters", bookCount: 2, readCount: 1 },
  ]);
});

test("counts each volume once, read once every book filed in it is read", () => {
  const books = [
    ["Volume 1", true],
    ["Volume 2 · Chapter 3", true],
    ["Volume 2 · Chapter 4", false],
    ["Volume 3 · Chapter 5", true],
    ["Chapter 9", true],
  ] as const;

  const counted = volumesReadOf(
    books.map(([title, isRead]) => ({ numbering: numberingOf(title), isRead })),
  );

  expect(counted).toEqual({ volumes: 3, read: 2 });
});

test("counts no volumes in a series of loose chapters", () => {
  const counted = volumesReadOf([
    { numbering: numberingOf("Chapter 9"), isRead: true },
  ]);

  expect(counted).toBeNull();
});

test("names the highest volume as the last one", () => {
  const books = ["Volume 3", "Volume 9", "Chapter 12", "Volume 5"].map(
    numberingOf,
  );

  expect(lastVolume(books)).toBe(9);
});

test("names no last volume in a series without volumes", () => {
  const books = ["Chapter 2", "Sketches"].map(numberingOf);

  expect(lastVolume(books)).toBeNull();
});

test("places a chapter titled with its volume in the volumes section, filed in that volume", () => {
  expect(numberingOf("Volume 2 · Chapter 5")).toEqual({
    kind: "chapter",
    numbers: { first: 5, last: 5 },
    volume: 2,
    section: "volumes",
  });
});

test("counts the volume a chapter is filed in as present, and as the last volume", () => {
  const books = [
    "Volume 1 · Chapter 1",
    "Volume 3 · Chapter 4",
    "Chapter 9",
  ].map(numberingOf);

  expect([missingVolumes(books), lastVolume(books)]).toEqual([
    [{ first: 2, last: 2 }],
    3,
  ]);
});

test("files a chapter in the volume it is read inside and no other book", () => {
  const chapter = { ...numberingOf("Chapter 2"), volume: 3 };
  const volumeBook = numberingOf("Volume 3");

  expect([
    isFiledInVolume(3, chapter),
    isFiledInVolume(4, chapter),
    isFiledInVolume(3, volumeBook),
    isFiledInVolume(null, volumeBook),
  ]).toEqual([true, false, false, true]);
});

test("counts a volume once whether a volume book or a chapter filed in it holds it", () => {
  const books = [
    "Volume 1",
    "Volume 2 · Chapter 3",
    "Volume 2 · Chapter 4",
    "Chapter 9",
  ].map(numberingOf);

  expect(volumeCountOf(books)).toBe(2);
});

test("counts each number a range file holds, once where ranges overlap", () => {
  const range = (first: number, last: number) => ({
    ...numberingOf("Volume 1"),
    numbers: { first, last },
  });

  expect(
    volumeCountOf([range(1, 3), range(4, 4), range(6, 6), range(3, 5)]),
  ).toBe(6);
});

test("counts a range wider than any series without walking it", () => {
  const wide = { ...numberingOf("Volume 1"), numbers: { first: 1, last: 4e9 } };

  expect(volumeCountOf([wide, numberingOf("Volume 2")])).toBe(4e9);
});

test("counts no volumes in a series of loose chapters and specials", () => {
  const books = ["Chapter 2", "Sketches"].map(numberingOf);

  expect(volumeCountOf(books)).toBe(0);
});

test("counts the chapters filed in no volume, leaving out those a volume holds", () => {
  const books = [
    "Volume 1",
    "Volume 2 · Chapter 3",
    "Chapter 9",
    "Chapter 10",
    "Sketches",
  ].map(numberingOf);

  expect(chapterCountOf(books)).toBe(2);
});

test("files a book titled Special and a number under the specials, counting no volume or chapter", () => {
  const special = numberingOf("Special 2");

  expect(special).toEqual({
    kind: "special",
    numbers: null,
    volume: null,
    section: "specials",
  });
  expect(volumeCountOf([special])).toBe(0);
  expect(chapterCountOf([special])).toBe(0);
  expect(sectionsOf([{ numbering: special, isRead: false }])).toEqual([
    { section: "specials", bookCount: 1, readCount: 0 },
  ]);
});
