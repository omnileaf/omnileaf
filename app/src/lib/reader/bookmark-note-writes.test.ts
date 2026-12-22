import { afterEach, expect, test, vi } from "vitest";

import { commands } from "#lib/ipc/bindings.ts";

import {
  keepBookmarkNoteWrite,
  openBookAfterNoteWrites,
} from "./bookmark-note-writes.ts";
import { bookIdIn } from "./opened-book.ts";

const FORMATS: Parameters<typeof commands.openBook>[1] = [];

function sampleBook() {
  const book = bookIdIn("0190a3e4-0000-8000-8000-0000000000b1");
  if (book === undefined) {
    throw new Error("the sample book id has no id's shape");
  }
  return book;
}

function refusingOpen() {
  return vi.spyOn(commands, "openBook").mockResolvedValue({
    status: "error",
    error: { code: "bookNotFound", message: "" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("opens a book once its pending note is saved", async () => {
  const book = sampleBook();
  const open = refusingOpen();
  const write = Promise.withResolvers<undefined>();
  const kept = keepBookmarkNoteWrite(book, write.promise);
  const opening = openBookAfterNoteWrites(
    book,
    FORMATS,
    new AbortController().signal,
  );

  await Promise.resolve();
  expect(open).not.toHaveBeenCalled();
  write.resolve(undefined);
  await Promise.all([kept, opening]);
  expect(open).toHaveBeenCalledExactlyOnceWith(book, FORMATS);
});

test("never opens a book the reader left while its note was being saved", async () => {
  const book = sampleBook();
  const open = refusingOpen();
  const write = Promise.withResolvers<undefined>();
  const kept = keepBookmarkNoteWrite(book, write.promise);
  const leaving = new AbortController();
  const opening = openBookAfterNoteWrites(book, FORMATS, leaving.signal);

  leaving.abort();
  write.resolve(undefined);
  await expect(opening).rejects.toThrow(DOMException);
  await kept;
  expect(open).not.toHaveBeenCalled();
});
