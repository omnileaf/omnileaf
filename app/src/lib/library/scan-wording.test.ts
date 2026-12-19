import { expect, test } from "vitest";

import type { FolderScan } from "#lib/ipc/bindings.ts";

import { addedTitle, addsBooks } from "./scan-wording.ts";

const SCAN: FolderScan = {
  name: "Comics",
  series: 2,
  books: 12,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

test("says how many books a scan added", () => {
  expect(addedTitle(SCAN, "Comics")).toBe("Added 12 books from Comics");
  expect(addedTitle({ ...SCAN, books: 1 }, "Comics")).toBe(
    "Added 1 book from Comics",
  );
});

test("says a scan added books, without a count, while 18+ series are left out", () => {
  expect(addedTitle({ ...SCAN, series: null, books: null }, "Comics")).toBe(
    "Added books from Comics",
  );
});

test.each([
  [12, true],
  [null, true],
  [0, false],
])("takes a scan that counted %s books as adding some: %s", (books, adds) => {
  expect(addsBooks({ ...SCAN, books })).toBe(adds);
});
