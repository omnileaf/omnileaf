import { expect, test } from "vitest";

import type { SeriesBook } from "#lib/ipc/bindings.ts";

import { tilesMatching } from "./section-search";
import { booksOnly, withChapterVolumesFolded } from "./section-tiles";

type BookId = SeriesBook["id"];

function book(name: string, shape: Partial<SeriesBook>): SeriesBook {
  return {
    id: name as BookId,
    position: 1,
    title: name,
    cover: null,
    addedAtMs: 0,
    reading: { state: "notStarted" },
    pageCount: null,
    isBookmarked: false,
    isFirstPageBookmarked: false,
    isNew: false,
    file: { kind: "present" },
    kind: null,
    numbers: null,
    volume: null,
    section: "volumes",
    ...shape,
  };
}

const ONE_FILE_VOLUME = book("harbour-volume", {
  kind: "volume",
  numbers: { first: 1, last: 1 },
});
const FOLDER_CHAPTERS = [
  book("tide-chapter", {
    kind: "chapter",
    numbers: { first: 7, last: 7 },
    volume: 2,
    title: "Tide Chapter",
  }),
  book("shade-chapter", {
    kind: "chapter",
    numbers: { first: 8, last: 8 },
    volume: 2,
    title: "Shade Chapter",
  }),
];
const TILES = withChapterVolumesFolded(
  booksOnly([ONE_FILE_VOLUME, ...FOLDER_CHAPTERS]),
  [],
);

function keptNames(search: string): string[] {
  return tilesMatching(TILES, search, "en").map((tile) =>
    tile.kind === "volume" ? `volume ${String(tile.volume)}` : tile.kind,
  );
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

test("keeps no volume when a chapter's name inside the folder volume is typed", () => {
  expect(keptNames("Tide Chapter")).toEqual([]);
  expect(keptNames("chapter 7")).toEqual([]);
});

test("keeps every tile while the search is blank", () => {
  expect(keptNames("  ")).toEqual(["book", "volume 2"]);
});
