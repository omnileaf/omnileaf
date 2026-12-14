import { expect, test, vi } from "vitest";

import type { FileRemoval } from "#lib/ipc/bindings.ts";
import { Notices } from "#lib/notices/notices.ts";
import { bookIdIn } from "#lib/reader/opened-book.ts";

import { noteRemoval } from "./removal-notice";

const BOOK = bookIdIn("5a4d1e00-0000-4000-8001-000001000001");

function stuckFile(name: string): FileRemoval {
  if (BOOK === undefined) {
    throw new Error("the book id has no id's shape");
  }
  return {
    book: BOOK,
    name,
    outcome: { kind: "failed", reason: "locked" },
  };
}

function bodyAfterRemoving(
  names: readonly string[],
  usesStandIns = false,
): string | undefined {
  const notices = new Notices();
  const show = vi.spyOn(notices, "show");

  noteRemoval(
    notices,
    {
      removedSeries: 0,
      removedBooks: 0,
      files: names.map(stuckFile),
    },
    usesStandIns,
  );

  return show.mock.calls[0]?.[0].body;
}

test("names the one file left on disk", () => {
  expect(bodyAfterRemoving(["a.cbz"])).toBe("Still on disk: a.cbz");
});

test("names all three files left on disk with nothing to count", () => {
  expect(bodyAfterRemoving(["a.cbz", "b.cbz", "c.cbz"])).toBe(
    "Still on disk: a.cbz, b.cbz, c.cbz",
  );
});

test("names the files left on disk", () => {
  expect(bodyAfterRemoving(["a.cbz", "b.cbz"])).toBe(
    "Still on disk: a.cbz, b.cbz",
  );
});

test("names the first three files left on disk and counts the rest", () => {
  expect(bodyAfterRemoving(["a.cbz", "b.cbz", "c.cbz", "d.cbz", "e.cbz"])).toBe(
    "Still on disk: a.cbz, b.cbz, c.cbz +2",
  );
});

test("names the files left on disk by their stand-ins while names are hidden", () => {
  const body = bodyAfterRemoving(
    ["Sample Book 01.cbz", "Sample Book 02.cbz"],
    true,
  );

  expect(body).toMatch(/^Still on disk: File \d+\.cbz, File \d+\.cbz$/);
  expect(body).not.toContain("Sample Book");
});

test("keeps the files-left-on-disk warning until it's closed", () => {
  const notices = new Notices();
  const show = vi.spyOn(notices, "show");

  noteRemoval(
    notices,
    { removedSeries: 0, removedBooks: 0, files: [stuckFile("a.cbz")] },
    false,
  );

  expect(show.mock.calls[0]?.[0].mayLapse).toBeUndefined();
});
