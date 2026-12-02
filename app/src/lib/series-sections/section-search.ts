import { m } from "#lib/paraglide/messages.js";
import { booksMatching } from "#lib/series/book-search.ts";

import { bookWords } from "./book-number-words";
import type { SectionTile } from "./section-tiles";

function tileWords(tile: SectionTile): string | undefined {
  switch (tile.kind) {
    case "book":
      return bookWords(tile.book);
    case "volume":
      return m.series_volume({ number: tile.volume });
    case "gap":
      return undefined;
  }
}

export function tilesMatching(
  tiles: readonly SectionTile[],
  search: string,
  locale: string,
): readonly SectionTile[] {
  const named = tiles.flatMap((tile) => {
    const title = tileWords(tile);
    return title === undefined ? [] : [{ tile, title }];
  });
  return booksMatching(named, search, locale).map(({ tile }) => tile);
}
