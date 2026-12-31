import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";

import { chapter } from "./book-fixture.ts";
import type { SeriesId } from "./series-id";
import { booksFiledIn } from "./volume-books.ts";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a4" as SeriesId;
const VOLUME = 2;

interface Asked {
  readonly id: unknown;
  readonly listing: unknown;
  readonly after: unknown;
}

afterEach(() => {
  clearMocks();
});

test("reads every page of the books filed in a volume, read and unread", async () => {
  const asked: Asked[] = [];
  mockIPC((_, args) => {
    const read = args as unknown as Asked;
    asked.push(read);
    return read.after === null
      ? { books: [chapter(1), chapter(2)], next: "2" }
      : { books: [chapter(3)], next: null };
  });

  const filed = await booksFiledIn(SERIES, VOLUME);

  const listing = { shown: "all", direction: "ascending", volume: VOLUME };
  expect(filed).toEqual([chapter(1), chapter(2), chapter(3)]);
  expect(asked).toEqual([
    { id: SERIES, listing, after: null },
    { id: SERIES, listing, after: "2" },
  ]);
});
