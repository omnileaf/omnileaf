import type { NumberRange, SeriesBook } from "#lib/ipc/bindings.ts";

export function book(
  position: number,
  reading: SeriesBook["reading"] = { state: "notStarted" },
): SeriesBook {
  return {
    id: `0190a3e4-0000-8000-8000-0000000000b${String(position)}` as SeriesBook["id"],
    position,
    title: `Volume ${String(position)}`,
    ownTitle: null,
    cover: null,
    addedAtMs: 0,
    reading,
    pageCount: 188,
    isBookmarked: false,
    isFirstPageBookmarked: false,
    isNew: false,
    file: { kind: "present" },
    kind: null,
    numbers: null,
    volume: null,
    section: "volumes",
  };
}

export function chapter(
  position: number,
  numbers: NumberRange | null = { first: position, last: position },
): SeriesBook {
  return { ...book(position), kind: "chapter", numbers, section: "chapters" };
}

export function namedBook(
  name: string,
  shape: Partial<SeriesBook>,
): SeriesBook {
  return {
    ...book(1),
    id: name as SeriesBook["id"],
    title: name,
    pageCount: null,
    ...shape,
  };
}
