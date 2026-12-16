import { afterEach, expect, onTestFinished, test, vi } from "vitest";

import type { FileRemoval } from "#lib/ipc/bindings.ts";
import { Notices } from "#lib/notices/notices.ts";
import { bookIdIn } from "#lib/reader/opened-book.ts";

import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";

import { noteRemoval } from "./removal-notice";

afterEach(forgetStandIns);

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

async function bodyAfterRemoving(
  names: readonly string[],
  usesStandIns = false,
): Promise<string | undefined> {
  const notices = new Notices();
  const show = vi.spyOn(notices, "show");

  await noteRemoval(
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

test("names the one file left on disk", async () => {
  expect(await bodyAfterRemoving(["a.cbz"])).toBe("Still on disk: a.cbz");
});

test("names all three files left on disk with nothing to count", async () => {
  expect(await bodyAfterRemoving(["a.cbz", "b.cbz", "c.cbz"])).toBe(
    "Still on disk: a.cbz, b.cbz, c.cbz",
  );
});

test("names the files left on disk", async () => {
  expect(await bodyAfterRemoving(["a.cbz", "b.cbz"])).toBe(
    "Still on disk: a.cbz, b.cbz",
  );
});

test("names the first three files left on disk and counts the rest", async () => {
  expect(
    await bodyAfterRemoving(["a.cbz", "b.cbz", "c.cbz", "d.cbz", "e.cbz"]),
  ).toBe("Still on disk: a.cbz, b.cbz, c.cbz +2");
});

test("names the files left on disk by their stand-ins while names are hidden", async () => {
  keepStandIns({
    files: [
      { name: "Sample Book 01.cbz", number: 2 },
      { name: "Sample Book 02.cbz", number: 1 },
    ],
  });

  const body = await bodyAfterRemoving(
    ["Sample Book 01.cbz", "Sample Book 02.cbz"],
    true,
  );

  expect(body).toBe("Still on disk: File 02, File 01");
  expect(body).not.toContain("Sample Book");
});

test("keeps the files-left-on-disk warning until it's closed", async () => {
  const notices = new Notices();
  const show = vi.spyOn(notices, "show");

  await noteRemoval(
    notices,
    { removedSeries: 0, removedBooks: 0, files: [stuckFile("a.cbz")] },
    false,
  );

  expect(show.mock.calls[0]?.[0].mayLapse).toBeUndefined();
});

test("waits for the library's numbers before naming the files left on disk", async () => {
  standInNumbers.connect({
    numbers: (asked) =>
      Promise.resolve(
        asked.map(({ kind, names }) => ({
          kind,
          numbers: names.map((name, at) => ({ name, number: at + 4 })),
        })),
      ),
    reportFailure: () => undefined,
  });
  onTestFinished(() => {
    standInNumbers.connect(undefined);
  });

  const body = await bodyAfterRemoving(["Sample Book 03.cbz"], true);

  expect(body).toBe("Still on disk: File 04");
});
