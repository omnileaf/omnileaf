import { booksMatching } from "#lib/series/book-search.ts";
import { standInBook } from "#lib/series/series-stand-ins.ts";

import { searchedBookNames } from "./book-number-words.ts";
import type { SectionTile } from "./section-tiles";
import { volumeTileName } from "./volume-tile-words";

function tileNames(
  tile: SectionTile,
  usesStandIns: boolean,
): readonly string[] {
  switch (tile.kind) {
    case "book":
      return searchedBookNames(
        usesStandIns ? standInBook(tile.book) : tile.book,
      );
    case "volume":
      return usesStandIns
        ? [volumeTileName(tile, usesStandIns)]
        : [
            volumeTileName(tile, usesStandIns),
            ...tile.chapters.map((chapter) => chapter.title),
          ];
    case "gap":
      return [];
  }
}

export function tilesMatching(
  tiles: readonly SectionTile[],
  search: string,
  locale: string,
  usesStandIns: boolean,
): readonly SectionTile[] {
  return booksMatching(
    tiles,
    (tile) => tileNames(tile, usesStandIns),
    search,
    locale,
  );
}
