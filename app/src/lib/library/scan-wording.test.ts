import { expect, test } from "vitest";

import type { FolderScan } from "#lib/ipc/bindings.ts";

import { addedTitle, addsBooks, problemsIn } from "./scan-wording.ts";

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

test("counts the files a scan couldn't read while 18+ series are shown", () => {
  expect(
    problemsIn({
      ...SCAN,
      unreadableBooks: 2,
      unreadableFolders: 1,
      skippedTypes: [{ fileType: "cbr", files: 3, firstLocations: [] }],
    }),
  ).toBe(
    "Couldn’t read 2 books in it. 3 CBR files can’t be opened yet. Couldn’t read 1 folder inside it.",
  );
});

test("says a scan left files unread, without a count, while 18+ series are left out", () => {
  expect(
    problemsIn({
      ...SCAN,
      unreadableBooks: null,
      unsupportedBooks: null,
      unreadableFolders: null,
      skippedTypes: [{ fileType: "cbr", files: null, firstLocations: [] }],
    }),
  ).toBe(
    "Some books couldn’t be read. Some CBR files can’t be opened yet. Some folders inside it couldn’t be read.",
  );
});
