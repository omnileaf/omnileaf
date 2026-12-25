import { expect, test } from "vitest";

import { namedBook } from "#lib/series/book-fixture.ts";

import { tilesMatching } from "./section-search";
import {
  booksOnly,
  type SectionTile,
  withChapterVolumesFolded,
  withGaps,
} from "./section-tiles";

const ONE_FILE_VOLUME = namedBook("harbour-volume", {
  kind: "volume",
  numbers: { first: 1, last: 1 },
});
const FOLDER_CHAPTERS = [
  namedBook("tide-chapter", {
    kind: "chapter",
    numbers: { first: 7, last: 7 },
    volume: 2,
    title: "Tide Chapter",
  }),
  namedBook("shade-chapter", {
    kind: "chapter",
    numbers: { first: 8, last: 8 },
    volume: 2,
    title: "Shade Chapter",
  }),
  namedBook("tide-extra", {
    kind: "chapter",
    numbers: null,
    volume: 2,
    title: "Tide Chapter",
  }),
];
const TILES = withChapterVolumesFolded(
  booksOnly([ONE_FILE_VOLUME, ...FOLDER_CHAPTERS]),
  [],
  "ascending",
);

function namesOf(tiles: readonly SectionTile[]): string[] {
  return tiles.map((tile) =>
    tile.kind === "volume" ? `volume ${String(tile.volume)}` : tile.kind,
  );
}

function keptNames(search: string): string[] {
  return namesOf(tilesMatching(TILES, search, "en", false));
}

test("keeps a volume of one file when its number is typed, and not the folder volume", () => {
  expect(keptNames("1")).toEqual(["book"]);
});

test("keeps a volume of chapters when its number is typed, and not the one-file volume", () => {
  expect(keptNames("2")).toEqual(["volume 2"]);
});

test("keeps each volume when its name is typed", () => {
  expect([keptNames("volume 1"), keptNames("volume 2")]).toEqual([
    ["book"],
    ["volume 2"],
  ]);
});

test("matches a volume of chapters whatever the case and the spaces around the search", () => {
  expect(keptNames("  VOLUME 2 ")).toEqual(["volume 2"]);
});

test("keeps a volume of chapters when the name of one of their files is typed", () => {
  expect([keptNames("Shade Chapter"), keptNames("tide")]).toEqual([
    ["volume 2"],
    ["volume 2"],
  ]);
});

test("keeps no volume of chapters by the number of one of them", () => {
  expect(keptNames("chapter 7")).toEqual([]);
});

test("keeps a volume of chapters by a file name with a number in it, and not by the number alone", () => {
  const tiles = withChapterVolumesFolded(
    booksOnly([
      namedBook("numbered-chapter", {
        kind: "chapter",
        numbers: { first: 6, last: 6 },
        volume: 2,
        title: "Shade c006.5",
      }),
    ]),
    [],
    "ascending",
  );
  const found = (search: string) =>
    namesOf(tilesMatching(tiles, search, "en", false));

  expect([found("c006"), found("6"), found(" 6.5 "), found("2")]).toEqual([
    ["volume 2"],
    [],
    [],
    ["volume 2"],
  ]);
});

test("keeps every tile while the search is blank", () => {
  expect(keptNames("  ")).toEqual(["book", "volume 2"]);
});

test("keeps no gap tile when a missing volume's number is typed", () => {
  const withMissingThree = withGaps(
    [
      namedBook("v2", { kind: "volume", numbers: { first: 2, last: 2 } }),
      namedBook("v4", { kind: "volume", numbers: { first: 4, last: 4 } }),
    ],
    {
      missing: [{ first: 3, last: 3 }],
      direction: "ascending",
      isComplete: true,
    },
  );

  expect(namesOf(withMissingThree)).toEqual(["book", "gap", "book"]);
  expect(namesOf(tilesMatching(withMissingThree, "3", "en", false))).toEqual(
    [],
  );
});

test("finds each tile by the stand-in it shows in Screenshot mode, and by no number of its own", () => {
  const at = (position: number, shape: Parameters<typeof namedBook>[1]) =>
    namedBook(`book ${String(position)}`, { ...shape, position });
  const tiles = withChapterVolumesFolded(
    booksOnly([
      at(3, { kind: "volume", numbers: { first: 4, last: 4 } }),
      at(4, {
        kind: "chapter",
        numbers: { first: 20, last: 20 },
        volume: 7,
        title: "Tide Chapter",
      }),
      at(5, { kind: "chapter", numbers: { first: 21, last: 21 }, volume: 7 }),
    ]),
    [],
    "ascending",
  );
  const found = (search: string) =>
    namesOf(tilesMatching(tiles, search, "en", true));

  expect([
    found("Book 3"),
    found("Books 4–5"),
    found("Volume 4"),
    found("Volume 7"),
    found("Tide Chapter"),
  ]).toEqual([["book"], ["volume 7"], [], [], []]);
});
