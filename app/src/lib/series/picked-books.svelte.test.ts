import { expect, test } from "vitest";

import type { SeriesBook } from "#lib/ipc/bindings.ts";
import type { Notices } from "#lib/notices/notices.ts";

import { namedBook } from "./book-fixture.ts";
import { PickedBooks } from "./picked-books.svelte.ts";

type BookId = SeriesBook["id"];

function pickedWith(asked: string[]): PickedBooks {
  return new PickedBooks({
    commands: () => ({
      bookmark: (books: BookId[]) => {
        asked.push(`bookmark ${books.join(" ")}`);
        return Promise.resolve({ newlyBookmarked: books, failed: false });
      },
      removeBookmarks: (books: BookId[]) => {
        asked.push(`remove ${books.join(" ")}`);
        return Promise.resolve([]);
      },
      restoreBookmarks: () => Promise.resolve(true),
      remove: () => Promise.resolve(undefined),
    }),
    notices: { offerUndo: () => undefined } as unknown as Notices,
    usesStandIns: () => false,
    onShown: () => undefined,
    onRemoved: () => Promise.resolve(),
  });
}

const SHOWN = [namedBook("v1", { isBookmarked: true })];
const ARRIVED = [...SHOWN, namedBook("v2", { isBookmarked: false })];

test("bookmarks no book when Remove bookmark was shown before more books arrived", async () => {
  const asked: string[] = [];

  await pickedWith(asked).toggleBookmarks(ARRIVED, false);

  expect(asked).toEqual([`remove ${ARRIVED.map(({ id }) => id).join(" ")}`]);
});

test("bookmarks only the books not yet bookmarked when Bookmark was shown", async () => {
  const asked: string[] = [];
  const books = [
    namedBook("v1", { isBookmarked: false }),
    namedBook("v2", { isBookmarked: true }),
  ];

  await pickedWith(asked).toggleBookmarks(books, true);

  expect(asked).toEqual([`bookmark ${books[0]?.id ?? ""}`]);
});
