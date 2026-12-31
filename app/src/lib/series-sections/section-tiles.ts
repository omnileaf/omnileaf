import type {
  ChapterVolume,
  NumberRange,
  SeriesBook,
  SortDirection,
} from "#lib/ipc/bindings.ts";

export type SectionTile =
  | { readonly kind: "book"; readonly book: SeriesBook }
  | {
      readonly kind: "volume";
      readonly volume: number;
      readonly chapters: readonly [SeriesBook, ...SeriesBook[]];
      readonly counts: ChapterVolume | undefined;
      readonly places: NumberRange;
    }
  | { readonly kind: "gap"; readonly missing: NumberRange };

export type PickKey = SeriesBook["id"] | `volume-${string}`;

export interface GapPlacing {
  readonly missing: readonly NumberRange[];
  readonly direction: SortDirection;
  readonly isComplete: boolean;
}

interface GapOrder {
  readonly sorted: (missing: readonly NumberRange[]) => NumberRange[];
  readonly comesBefore: (missing: NumberRange, volume: number) => boolean;
}

const GAP_ORDERS = {
  ascending: {
    sorted: (missing) => missing.toSorted((a, b) => a.first - b.first),
    comesBefore: (missing, volume) => missing.first < volume,
  },
  descending: {
    sorted: (missing) => missing.toSorted((a, b) => b.first - a.first),
    comesBefore: (missing, volume) => volume <= missing.first,
  },
} satisfies Record<SortDirection, GapOrder>;

function bookTile(book: SeriesBook): SectionTile {
  return { kind: "book", book };
}

function gapTile(missing: NumberRange): SectionTile {
  return { kind: "gap", missing };
}

function placingVolume(book: SeriesBook): number | undefined {
  switch (book.kind) {
    case "volume":
      return book.numbers?.first;
    case "chapter":
      return book.volume ?? undefined;
    case "special":
    case null:
      return undefined;
  }
}

export function booksOnly(
  books: readonly SeriesBook[],
): readonly SectionTile[] {
  return books.map(bookTile);
}

export function withGaps(
  books: readonly SeriesBook[],
  placing: GapPlacing,
): readonly SectionTile[] {
  const order = GAP_ORDERS[placing.direction];
  const waiting = order.sorted(placing.missing);
  const tiles: SectionTile[] = [];
  for (const book of books) {
    const volume = placingVolume(book);
    while (
      volume !== undefined &&
      waiting[0] !== undefined &&
      order.comesBefore(waiting[0], volume)
    ) {
      tiles.push(gapTile(waiting[0]));
      waiting.shift();
    }
    tiles.push(bookTile(book));
  }
  return placing.isComplete ? [...tiles, ...waiting.map(gapTile)] : tiles;
}

function filedVolume(book: SeriesBook): number | undefined {
  return book.kind === "chapter" ? (book.volume ?? undefined) : undefined;
}

export function volumeKey(volume: number): PickKey {
  return `volume-${String(volume)}`;
}

function placesFrom(
  position: number,
  count: number,
  direction: SortDirection,
): NumberRange {
  return direction === "ascending"
    ? { first: position, last: position + count - 1 }
    : { first: position - count + 1, last: position };
}

export function withChapterVolumesFolded(
  tiles: readonly SectionTile[],
  counts: readonly ChapterVolume[],
  direction: SortDirection,
): readonly SectionTile[] {
  const folded: SectionTile[] = [];
  const volumeTile = (
    volume: number,
    held: readonly [SeriesBook, ...SeriesBook[]],
  ): SectionTile => {
    const counted = counts.find((each) => each.volume === volume);
    return {
      kind: "volume",
      volume,
      chapters: held,
      counts: counted,
      places: placesFrom(
        held[0].position,
        counted?.bookCount ?? held.length,
        direction,
      ),
    };
  };
  let chapters: [SeriesBook, ...SeriesBook[]] | undefined;
  for (const tile of tiles) {
    const volume = tile.kind === "book" ? filedVolume(tile.book) : undefined;
    const last = folded.at(-1);
    if (tile.kind !== "book" || volume === undefined) {
      folded.push(tile);
    } else if (
      chapters !== undefined &&
      last?.kind === "volume" &&
      last.volume === volume
    ) {
      chapters.push(tile.book);
      folded[folded.length - 1] = volumeTile(volume, chapters);
    } else {
      chapters = [tile.book];
      folded.push(volumeTile(volume, chapters));
    }
  }
  return folded;
}

export function pickKeyOf(tile: SectionTile): PickKey | undefined {
  switch (tile.kind) {
    case "book":
      return tile.book.id;
    case "volume":
      return volumeKey(tile.volume);
    case "gap":
      return undefined;
  }
}

export function pickKeysOf(tiles: readonly SectionTile[]): readonly PickKey[] {
  return tiles.flatMap((tile) => pickKeyOf(tile) ?? []);
}

/** The cover that takes the place of one about to go: the next to stay, or the last to stay before it. */
export function keyAfterRemoval(
  keys: readonly PickKey[],
  from: PickKey,
  isGoing: (key: PickKey) => boolean,
): PickKey | undefined {
  const place = keys.indexOf(from);
  return (
    keys.slice(place + 1).find((key) => !isGoing(key)) ??
    keys.slice(0, place).findLast((key) => !isGoing(key))
  );
}

export interface PickedCover {
  readonly key: PickKey;
  readonly books: readonly SeriesBook[];
}

export function pickedCoversIn(
  tiles: readonly SectionTile[],
  isPicked: (key: PickKey) => boolean,
): PickedCover[] {
  return tiles.flatMap((tile) => {
    const key = pickKeyOf(tile);
    if (key === undefined || tile.kind === "gap" || !isPicked(key)) {
      return [];
    }
    return [{ key, books: tile.kind === "book" ? [tile.book] : tile.chapters }];
  });
}

/** The books under the covers, each once, though one filed anew between two reads is under both. */
export function booksUnder(covers: readonly PickedCover[]): SeriesBook[] {
  const books = covers.flatMap((cover) => cover.books);
  return [...new Map(books.map((book) => [book.id, book])).values()];
}

/** The picked volume at the end of a list still loading, which may have books still to come. */
export function pickedVolumeStillComing(
  tiles: readonly SectionTile[],
  isPicked: (key: PickKey) => boolean,
  isComplete: boolean,
): number | undefined {
  const last = tiles.at(-1);
  return !isComplete &&
    last?.kind === "volume" &&
    isPicked(volumeKey(last.volume))
    ? last.volume
    : undefined;
}

export function tileKey(tile: SectionTile): string {
  switch (tile.kind) {
    case "book":
      return tile.book.id;
    case "volume":
      return volumeKey(tile.volume);
    case "gap":
      return `gap-${String(tile.missing.first)}`;
  }
}
