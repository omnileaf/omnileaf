import { booksMatching } from "#lib/series/book-search.ts";
import { standInBook } from "#lib/series/series-stand-ins.ts";

import { searchedBookNames } from "./book-number-words.ts";
import type { SectionTile } from "./section-tiles";
import { volumeTileName } from "./volume-tile-words";

const NUMBER_ALONE = /^\s*\p{Nd}+(?:[.,]\p{Nd}+)?\s*$/u;

function tileNames(
  tile: SectionTile,
  usesStandIns: boolean,
  findsChapterFiles: boolean,
): readonly string[] {
  switch (tile.kind) {
    case "book":
      return searchedBookNames(
        usesStandIns ? standInBook(tile.book) : tile.book,
      );
    case "volume":
      return [
        volumeTileName(tile, usesStandIns),
        ...(findsChapterFiles
          ? tile.chapters.map((chapter) => chapter.title)
          : []),
      ];
    case "gap":
      return [];
  }
}

/** A number alone is the number of a tile, so it never finds a volume by a chapter inside it. */
export function tilesMatching(
  tiles: readonly SectionTile[],
  search: string,
  locale: string,
  usesStandIns: boolean,
): readonly SectionTile[] {
  const findsChapterFiles = !usesStandIns && !NUMBER_ALONE.test(search);
  return booksMatching(
    tiles,
    (tile) => tileNames(tile, usesStandIns, findsChapterFiles),
    search,
    locale,
  );
}
