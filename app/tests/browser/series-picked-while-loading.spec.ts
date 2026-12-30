import type { Locator, Page } from "@playwright/test";

import { CommandFailure } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  selectByLongPress,
  test,
} from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import {
  SectionShelf,
  type ShelvedBook,
  volumes,
} from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const BOOKS_ON_THE_FIRST_PAGE = 3;
const REST = "the rest";
const VOLUME_TWO = [1, 2, 3, 4, 5] as const;
const MARKS = [
  { action: "Mark read", mark: "read", said: "Marked 5 books read" },
  { action: "Mark unread", mark: "unread", said: "Marked 5 books unread" },
] as const;
const FAILURES = [
  {
    action: "Mark read",
    said: "Couldn’t mark those books. Try again.",
  },
  {
    action: "Mark unread",
    said: "Couldn’t mark those books. Try again.",
  },
  { action: "Bookmark", said: "Couldn’t keep the bookmark" },
  { action: "Delete", said: "Couldn’t remove them. Try again." },
] as const;

function chaptersOf(volume: number, count: number): ShelvedBook[] {
  return Array.from({ length: count }, (_, index) => ({
    kind: "chapter",
    volume,
    numbers: { first: volume * 10 + index, last: volume * 10 + index },
  }));
}

let shelf = new SectionShelf([]);
let bookmarked: string[] = [];
let rest = Promise.withResolvers<undefined>();
let isRestRefused = false;

test.beforeEach(({ platform }) => {
  test.skip(platform !== "android", "an Android phone folds a volume's books");
  shelf = new SectionShelf([
    ...volumes(1),
    ...chaptersOf(2, VOLUME_TWO.length),
    ...chaptersOf(3, 2),
    { kind: "special", title: "Extra.cbz" },
  ]);
  bookmarked = [];
  rest = Promise.withResolvers<undefined>();
  isRestRefused = false;
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: async (id, listing, after) => {
      const listed = await shelf.backend().seriesBooks(id, listing, after);
      const isFirstPage = after === null && listing.volume == null;
      if (!isFirstPage) {
        await rest.promise;
      }
      if (!isFirstPage && isRestRefused) {
        throw new CommandFailure({
          code: "internal",
          message: "something went wrong inside the app",
        });
      }
      if (listing.volume != null) {
        return listed;
      }
      return isFirstPage && listed.books.length > BOOKS_ON_THE_FIRST_PAGE
        ? { books: listed.books.slice(0, BOOKS_ON_THE_FIRST_PAGE), next: REST }
        : {
            books: isFirstPage
              ? listed.books
              : listed.books.slice(BOOKS_ON_THE_FIRST_PAGE),
            next: null,
          };
    },
    markBooksUndoable: (books, mark) =>
      shelf.backend().markBooksUndoable(books, mark),
    bookmarkPages: (book) => {
      bookmarked = [...bookmarked, book];
      return null;
    },
    previewRemoval: (targets) => ({
      books: targets.length,
      files: targets.length,
      folders: 1,
    }),
  },
});

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" });
}

function pickBox(page: Page, name: string): Locator {
  return covers(page).getByRole("checkbox", { name });
}

function question(page: Page): Locator {
  return page.getByRole("alertdialog", { name: "Remove from your library?" });
}

function notice(page: Page, words: string): Locator {
  return page
    .getByRole("region", { name: /^Notifications/u })
    .getByText(words, { exact: true });
}

function volumeTwo(): string[] {
  return VOLUME_TWO.map((index) => shelf.idOf(index));
}

/** Picks the second volume, two of whose five books are on the page, and presses an action. */
async function pressOnVolumeTwo(page: Page, action: string): Promise<void> {
  await page.goto("/");
  await expect(heading(page, "Library")).toBeVisible();
  await followInApp(page, `/series/${SERIES_ID}`);
  await expect(heading(page, SERIES_TITLE)).toBeVisible();
  await expect(covers(page).getByRole("listitem")).toHaveCount(2);
  await selectByLongPress(page, covers(page).getByRole("listitem").nth(1));
  await expect(pickBox(page, "Volume 2")).toBeChecked();
  await page
    .getByRole("group", { name: "Selected books" })
    .getByRole("button", { name: action, exact: true })
    .click();
}

async function stopPicking(page: Page): Promise<void> {
  await page.goBack();
  await expect(covers(page).getByRole("checkbox")).toHaveCount(0);
  await expect(heading(page, SERIES_TITLE)).toBeVisible();
}

test.describe(
  "a volume picked while its books are still loading",
  { tag: "@native" },
  () => {
    for (const { action, mark, said } of MARKS) {
      test(`takes ${action} through when Back stops picking at once`, async ({
        page,
      }) => {
        await pressOnVolumeTwo(page, action);

        await stopPicking(page);
        rest.resolve(undefined);

        await expect(notice(page, said)).toBeVisible();
        expect(shelf.marked).toEqual([{ books: volumeTwo(), mark }]);
      });
    }

    test("is bookmarked when Back stops picking at once", async ({ page }) => {
      await pressOnVolumeTwo(page, "Bookmark");

      await stopPicking(page);
      rest.resolve(undefined);

      await expect.poll(() => bookmarked).toEqual(volumeTwo());
    });

    test("is marked read when the page is left at once", async ({ page }) => {
      await pressOnVolumeTwo(page, "Mark read");

      await stopPicking(page);
      await page.goBack();
      await expect(heading(page, "Library")).toBeVisible();
      rest.resolve(undefined);

      await expect(notice(page, "Marked 5 books read")).toBeVisible();
      expect(shelf.marked).toEqual([{ books: volumeTwo(), mark: "read" }]);
    });

    test("is marked read when another tab is opened at once", async ({
      page,
    }) => {
      await pressOnVolumeTwo(page, "Mark read");

      await stopPicking(page);
      await page.getByRole("tab", { name: /Specials/u }).click();
      await expect(covers(page)).toHaveCount(0);
      rest.resolve(undefined);

      await expect(notice(page, "Marked 5 books read")).toBeVisible();
      expect(shelf.marked).toEqual([{ books: volumeTwo(), mark: "read" }]);
    });

    test("is marked read without the cover tapped after the press", async ({
      page,
    }) => {
      await pressOnVolumeTwo(page, "Mark read");

      await pickBox(page, "Volume 1").click();
      await expect(pickBox(page, "Volume 1")).toBeChecked();
      rest.resolve(undefined);

      await expect(notice(page, "Marked 5 books read")).toBeVisible();
      expect(shelf.marked).toEqual([{ books: volumeTwo(), mark: "read" }]);
    });

    test("leaves covers picked anew after Back as they are", async ({
      page,
    }) => {
      await pressOnVolumeTwo(page, "Mark read");
      await stopPicking(page);
      await selectByLongPress(page, covers(page).getByRole("listitem").first());

      rest.resolve(undefined);

      await expect(notice(page, "Marked 5 books read")).toBeVisible();
      await framesPassed(page);
      await expect(pickBox(page, "Volume 1")).toBeChecked();
      expect(shelf.marked).toEqual([{ books: volumeTwo(), mark: "read" }]);
    });

    test("is all Delete asks about, without the cover tapped after the press", async ({
      page,
    }) => {
      await pressOnVolumeTwo(page, "Delete");

      await pickBox(page, "Volume 1").click();
      await expect(pickBox(page, "Volume 1")).toBeChecked();
      rest.resolve(undefined);

      await expect(question(page)).toContainText("5 books leave your library.");
    });

    test("is not asked about once Back takes Delete back", async ({ page }) => {
      await pressOnVolumeTwo(page, "Delete");

      await stopPicking(page);
      rest.resolve(undefined);

      await expect(covers(page).getByRole("listitem")).toHaveCount(3);
      await framesPassed(page);
      await expect(question(page)).toHaveCount(0);
    });

    for (const { action, said } of FAILURES) {
      test(`says so when ${action} can't read them`, async ({ page }) => {
        await pressOnVolumeTwo(page, action);

        isRestRefused = true;
        rest.resolve(undefined);

        await expect(notice(page, said)).toBeVisible();
        expect(shelf.marked).toEqual([]);
        expect(bookmarked).toEqual([]);
      });
    }

    test("says so when Mark read can't read them after Back", async ({
      page,
    }) => {
      await pressOnVolumeTwo(page, "Mark read");

      await stopPicking(page);
      isRestRefused = true;
      rest.resolve(undefined);

      await expect(
        notice(page, "Couldn’t mark those books. Try again."),
      ).toBeVisible();
      expect(shelf.marked).toEqual([]);
    });
  },
);
