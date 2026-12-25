import { booksMatching } from "#lib/series/book-search.ts";
import { shownBookName } from "#lib/series/series-stand-ins.ts";

import type { SectionTile } from "./section-tiles";
import { volumeTileName } from "./volume-tile-words";

function tileWords(
  tile: SectionTile,
  usesStandIns: boolean,
): string | undefined {
  switch (tile.kind) {
    case "book":
      return shownBookName(tile.book, usesStandIns);
    case "volume":
      return volumeTileName(tile, usesStandIns);
    case "gap":
      return undefined;
  }
}

export function tilesMatching(
  tiles: readonly SectionTile[],
  search: string,
  locale: string,
  usesStandIns: boolean,
): readonly SectionTile[] {
  const named = tiles.flatMap((tile) => {
    const title = tileWords(tile, usesStandIns);
    return title === undefined ? [] : [{ tile, title }];
  });
  return booksMatching(named, search, locale).map(({ tile }) => tile);
}
