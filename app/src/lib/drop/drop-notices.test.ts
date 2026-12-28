import { expect, test, vi } from "vitest";

import type { FolderScan } from "#lib/ipc/bindings.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";

import {
  droppedNotices,
  noticeDroppedFailure,
  reportFileFailure,
  unreadableFileNotice,
} from "./drop-notices.ts";

const SCAN: FolderScan = {
  name: "Downloads",
  series: 1,
  books: 12,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

const plainName = (scan: FolderScan): string => scan.name;

test("says how many books were added from each folder", () => {
  const notices = droppedNotices(
    { kind: "added", folders: [SCAN, { ...SCAN, name: "More", books: 1 }] },
    plainName,
  );

  expect(notices.map((notice) => notice.title)).toEqual([
    "Added 12 books from Downloads",
    "Added 1 book from More",
  ]);
});

test("says when a folder held no books", () => {
  const notices = droppedNotices(
    { kind: "added", folders: [{ ...SCAN, books: 0 }] },
    plainName,
  );

  expect(notices.map((notice) => notice.title)).toEqual([
    "Found no books in Downloads.",
  ]);
});

test("shows the stand-in name when the folder's own is hidden", () => {
  const notices = droppedNotices(
    { kind: "added", folders: [SCAN] },
    () => "Folder 1",
  );

  expect(notices[0]?.title).toBe("Added 12 books from Folder 1");
});

test("says how many files were copied into the home folder", () => {
  const notices = droppedNotices({ kind: "copied", files: 3 }, plainName);

  expect(notices.map((notice) => notice.title)).toEqual([
    "Copied 3 files into your home folder",
  ]);
});

test("says books were added, without a count, while 18+ series are left out", () => {
  const notices = droppedNotices(
    { kind: "added", folders: [{ ...SCAN, series: null, books: null }] },
    plainName,
  );

  expect(notices.map((notice) => notice.title)).toEqual([
    "Added books from Downloads",
  ]);
});

test("still says a folder held no books while 18+ series are left out", () => {
  const notices = droppedNotices(
    { kind: "added", folders: [{ ...SCAN, series: 0, books: 0 }] },
    plainName,
  );

  expect(notices.map((notice) => notice.title)).toEqual([
    "Found no books in Downloads.",
  ]);
});

test("says files were copied, without a count, while 18+ series are left out", () => {
  const notices = droppedNotices({ kind: "copied", files: null }, plainName);

  expect(notices.map((notice) => notice.title)).toEqual([
    "Copied files into your home folder",
  ]);
});

test("says nothing about files opened for reading", () => {
  const notices = droppedNotices(
    { kind: "reading", book: "book" as never, isInLibrary: false },
    plainName,
  );

  expect(notices).toEqual([]);
});

test("explains a file that could not be read", () => {
  const notice = unreadableFileNotice({
    code: "bookUnreadable",
    message: "damaged",
  });

  expect(notice).toMatchObject({
    tone: "warning",
    title: "This book couldn’t be opened",
    body: "Its file may have moved, or be damaged.",
  });
});

test("asks to try again when a file took too long to come", () => {
  const notice = unreadableFileNotice({
    code: "bookTookTooLong",
    message: "the book's file took too long to come",
  });

  expect(notice).toMatchObject({
    tone: "warning",
    title: "Couldn’t open this book. Try again later.",
  });
});

test("explains a file of a type this version cannot read", () => {
  const notice = unreadableFileNotice({
    code: "bookTypeUnsupported",
    message: "cbr",
  });

  expect(notice).toMatchObject({
    tone: "warning",
    title: "Omnileaf can’t open this file",
    body: "Omnileaf opens CBZ and CB7 files. The file stays where it is.",
  });
});

test("leaves any other failure to be reported as it is", () => {
  expect(
    unreadableFileNotice({ code: "internal", message: "broken" }),
  ).toBeUndefined();
  expect(unreadableFileNotice(new Error("broken"))).toBeUndefined();
});

test("shows the explanation for an unreadable file and reports nothing", () => {
  const shown: Notice[] = [];
  const reported: unknown[] = [];

  reportFileFailure(
    { show: (notice) => shown.push(notice) },
    { code: "bookUnreadable", message: "damaged" },
    (error) => reported.push(error),
  );

  expect(shown.map((notice) => notice.title)).toEqual([
    "This book couldn’t be opened",
  ]);
  expect(reported).toEqual([]);
});

test("reports a failure it has no explanation for", () => {
  const shown: Notice[] = [];
  const reported: unknown[] = [];
  const failure = new Error("broken");

  reportFileFailure(
    { show: (notice) => shown.push(notice) },
    failure,
    (error) => reported.push(error),
  );

  expect(shown).toEqual([]);
  expect(reported).toEqual([failure]);
});

test("says dropped files couldn't be used when the failure has no explanation of its own", () => {
  const { notices, shown } = recorded();

  noticeDroppedFailure(notices, { code: "internal", message: "broken" }, 3);

  expect(shown.map((notice) => notice.title)).toEqual([
    "Couldn’t use those files. Try again.",
  ]);
});

test("says a single dropped file couldn't be used, in the singular", () => {
  const { notices, shown } = recorded();

  noticeDroppedFailure(notices, { code: "internal", message: "broken" }, 1);

  expect(shown.map((notice) => notice.title)).toEqual([
    "Couldn’t use that file. Try again.",
  ]);
});

test("keeps the explanation of an unreadable dropped file", () => {
  const { notices, shown } = recorded();

  noticeDroppedFailure(notices, { code: "bookUnreadable", message: "x" }, 2);

  expect(shown.map((notice) => notice.title)).toEqual([
    "This book couldn’t be opened",
  ]);
});

test("reports a dropped failure the core never sent, with no notice", () => {
  const { notices, shown } = recorded();
  const reported: unknown[] = [];
  vi.stubGlobal("reportError", (error: unknown) => reported.push(error));
  const failure = new TypeError("notice is not a function");

  noticeDroppedFailure(notices, failure, 2);
  vi.unstubAllGlobals();

  expect(shown).toEqual([]);
  expect(reported).toEqual([failure]);
});

function recorded(): { notices: Pick<Notices, "show">; shown: Notice[] } {
  const shown: Notice[] = [];
  return { notices: { show: (notice) => shown.push(notice) }, shown };
}
