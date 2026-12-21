import { expect, test } from "vitest";

import type { FileChanges, LibraryFolder } from "#lib/ipc/bindings.ts";

import { rescanReport } from "./rescan-report.ts";

const FOLDER: LibraryFolder = {
  id: "folder-1" as LibraryFolder["id"],
  kind: "linked",
  name: "Comics",
  location: "/media/Comics",
  isAvailable: true,
};

const NO_CHANGES: FileChanges = {
  added: 0,
  updated: 0,
  moved: 0,
  removed: 0,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

function reportOf(changes: Partial<FileChanges>): string[] {
  return rescanReport(
    FOLDER,
    { kind: "rescanned", ...NO_CHANGES, ...changes },
    [],
  );
}

test("counts each change", () => {
  expect(reportOf({ added: 3, updated: 1, moved: 2, removed: 4 })).toEqual([
    "Rescanned Comics.",
    "3 books added.",
    "1 book updated.",
    "2 books moved or renamed.",
    "4 books removed.",
  ]);
});

test("says each change without a count while 18+ series are left out", () => {
  expect(
    reportOf({ added: null, updated: null, moved: null, removed: null }),
  ).toEqual([
    "Rescanned Comics.",
    "Books added.",
    "Books updated.",
    "Books moved or renamed.",
    "Books removed.",
  ]);
});

test("names only the changes that happened while 18+ series are left out", () => {
  expect(reportOf({ added: null })).toEqual([
    "Rescanned Comics.",
    "Books added.",
  ]);
});

test("says a folder is up to date when nothing changed, counted or not", () => {
  expect(reportOf({})).toEqual(["Comics is up to date."]);
});

test("says books, folders and files were left unread, without a count, while 18+ series are left out", () => {
  expect(
    reportOf({
      unreadableBooks: null,
      unsupportedBooks: null,
      unreadableFolders: null,
    }),
  ).toEqual([
    "Comics is up to date.",
    "Some books couldn’t be read.",
    "Some files are RAR archives, which this version can’t open yet.",
    "Some folders inside it couldn’t be read.",
  ]);
});

test("counts the books, folders and files left unread while 18+ series are shown", () => {
  expect(
    reportOf({ unreadableBooks: 1, unsupportedBooks: 2, unreadableFolders: 3 }),
  ).toEqual([
    "Comics is up to date.",
    "Couldn’t read 1 book in it.",
    "2 files are RAR archives, which this version can’t open yet.",
    "Couldn’t read 3 folders inside it.",
  ]);
});
