import type { BookFile, BookPlace } from "#lib/ipc/bindings.ts";
import { fileStandIn } from "#lib/screenshot-mode/stand-ins.ts";
import {
  standInBookPlace,
  standInOpenedBook,
} from "#lib/series/series-stand-ins.ts";
import { bookPlaceByNumber, shownOpenedBook } from "#lib/series/shown-names.ts";

import type { BookShown } from "./opened-book.ts";

function placeStandIn(place: BookPlace | null): BookPlace | null {
  return place === null ? null : standInBookPlace(place);
}

function fileOf(file: BookFile | null): BookFile | null {
  return file === null ? null : { ...file, name: fileStandIn(file.name) };
}

export function standInShown(shown: BookShown): BookShown {
  switch (shown.kind) {
    case "found":
      return { kind: "found", book: standInOpenedBook(shown.book) };
    case "unsupported":
      return {
        kind: "unsupported",
        place: placeStandIn(shown.place),
        file: fileOf(shown.file),
      };
    case "missing":
    case "unreadable":
    case "failed":
    case "notConnected":
      return { kind: shown.kind, place: placeStandIn(shown.place) };
  }
}

function numberedPlace(place: BookPlace | null): BookPlace | null {
  return place === null ? null : bookPlaceByNumber(place);
}

export function shownByNumber(shown: BookShown): BookShown {
  return shown.kind === "found"
    ? { kind: "found", book: shownOpenedBook(shown.book, false) }
    : { ...shown, place: numberedPlace(shown.place) };
}
