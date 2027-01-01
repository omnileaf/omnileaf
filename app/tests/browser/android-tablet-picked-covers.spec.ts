import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  selectByLongPress,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const NARROWEST = { width: 600, height: 960 };
const UPRIGHT = { width: 820, height: 1180 };
const SIDEWAYS = { width: 1180, height: 820 };
const TABLETS = [UPRIGHT, SIDEWAYS];
const PHONE_ON_ITS_SIDE = { width: 915, height: 412 };
const CLEARED_BOOKMARKS_RECEIPT = 210;
const ACTIONS = ["Mark read", "Mark unread", "Bookmark", "Delete"];
const CLEAR = /^Clear the selection/u;

type RemovalTargets = Parameters<FakeBackend["removeFromLibrary"]>[0];

let shelf = new SectionShelf([]);
let shelvedIds: string[] = [];
let removed: {
  readonly targets: RemovalTargets;
  readonly deleteFiles: boolean;
}[] = [];
let bookmarked: string[] = [];
let cleared: string[][] = [];
let restored: number[] = [];
let isEveryBookBookmarked = false;
let isRemovalRefused = false;

test.beforeEach(() => {
  shelf = new SectionShelf(volumes(1, 2, 3, 4));
  shelvedIds = [0, 1, 2, 3].map((index) => shelf.idOf(index));
  removed = [];
  bookmarked = [];
  cleared = [];
  restored = [];
  isEveryBookBookmarked = false;
  isRemovalRefused = false;
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: async (id, listing, after) => {
      const listed = await shelf.backend().seriesBooks(id, listing, after);
      return {
        ...listed,
        books: listed.books.map((book) => ({
          ...book,
          isBookmarked: isEveryBookBookmarked,
        })),
      };
    },
    markBooksUndoable: (books, mark) =>
      shelf.backend().markBooksUndoable(books, mark),
    bookmarkPages: (book) => {
      bookmarked = [...bookmarked, book];
      return null;
    },
    clearBookmarksUndoable: (books) => {
      cleared = [...cleared, [...books]];
      return {
        cleared: books.map((book) => ({ book, pages: [0] })),
        undo: CLEARED_BOOKMARKS_RECEIPT,
      };
    },
    undoLibraryChange: (receipt) => {
      restored = [...restored, receipt];
      return "restored";
    },
    previewRemoval: (targets) => ({
      books: targets.length,
      files: targets.length,
      folders: 1,
    }),
    removeFromLibrary: (targets, deleteFiles) => {
      if (isRemovalRefused) {
        throw new CommandFailure({
          code: "internal",
          message: "something went wrong inside the app",
        });
      }
      removed = [...removed, { targets: [...targets], deleteFiles }];
      shelf.take(targets.map(({ id }) => id));
      return { removedSeries: 0, removedBooks: targets.length, files: [] };
    },
  },
});

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" });
}

function coverOf(page: Page, volume: number): Locator {
  return covers(page)
    .getByRole("listitem")
    .filter({ hasText: `Volume ${String(volume)}` });
}

function pickBox(page: Page, volume: number): Locator {
  return covers(page).getByRole("checkbox", {
    name: `Volume ${String(volume)}`,
    exact: true,
  });
}

function bar(page: Page): Locator {
  return page.getByRole("group", { name: "Selected books" });
}

function action(page: Page, name: string): Locator {
  return bar(page).getByRole("button", { name, exact: true });
}

function question(page: Page): Locator {
  return page.getByRole("alertdialog", { name: "Remove from your library?" });
}

function volumeLink(page: Page, volume: number): Locator {
  return covers(page).getByRole("link", {
    name: new RegExp(`^Volume ${String(volume)}\\b`, "u"),
  });
}

async function removePicked(page: Page): Promise<void> {
  await action(page, "Delete").click();
  await question(page).getByRole("button", { name: "Remove" }).click();
  await expect(question(page)).toBeHidden();
}

function books(...volumesPicked: number[]): RemovalTargets {
  return shelvedIds
    .filter((_, index) => volumesPicked.includes(index + 1))
    .map((id) => ({ kind: "book", id }));
}

async function pick(page: Page, first: number, ...others: number[]) {
  await page.goto("/");
  await page.goto(`/series/${SERIES_ID}`);
  await covers(page).scrollIntoViewIfNeeded();
  await expect(covers(page).getByRole("listitem")).toHaveCount(4);
  await selectByLongPress(page, coverOf(page, first));
  for (const volume of others) {
    await pickBox(page, volume).click();
  }
  await expect(
    covers(page).getByRole("checkbox", { checked: true }),
  ).toHaveCount(1 + others.length);
  await expect(bar(page)).toBeVisible();
}

for (const tablet of TABLETS) {
  test.describe(
    `picking a series' covers on an Android tablet ${String(tablet.width)}px wide`,
    { tag: "@native" },
    () => {
      test.use({ viewport: tablet });

      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android tablets");
      });

      test("offers Mark read, Mark unread, Bookmark and Delete, as the book rows do", async ({
        page,
      }) => {
        await pick(page, 1);

        const buttons = bar(page).getByRole("button");
        await expect(buttons).toHaveCount(ACTIONS.length);
        for (const [index, name] of ACTIONS.entries()) {
          await expect(buttons.nth(index)).toHaveAccessibleName(name);
        }
        await expect(page.getByRole("button", { name: CLEAR })).toBeVisible();
      });

      test("asks before it removes the picked books, and removes only them, leaving their files", async ({
        page,
      }) => {
        await pick(page, 1, 3);

        await action(page, "Delete").click();

        await expect(question(page)).toContainText(
          "2 books leave your library.",
        );
        expect(removed).toEqual([]);
        await question(page).getByRole("button", { name: "Remove" }).click();
        await expect(question(page)).toBeHidden();
        expect(removed).toEqual([{ targets: books(1, 3), deleteFiles: false }]);
        await expect(
          page.getByText("2 books removed from your library"),
        ).toBeVisible();
        await expect(bar(page)).toHaveCount(0);
      });

      test("deletes the picked books' files only once that is ticked", async ({
        page,
      }) => {
        await pick(page, 2);
        await action(page, "Delete").click();
        await expect(question(page)).toContainText(
          "1 book leaves your library.",
        );

        await question(page).getByRole("checkbox").click();
        await question(page)
          .getByRole("button", { name: /^Remove|^Delete/u })
          .click();

        await expect(question(page)).toBeHidden();
        expect(removed).toEqual([{ targets: books(2), deleteFiles: true }]);
      });

      for (const [place, picked, next] of [
        ["after the removed ones", [1, 2], 3],
        ["before the removed ones when they were the last", [3, 4], 2],
      ] as const) {
        test(`gives the focus to the cover ${place}`, async ({ page }) => {
          const [first, ...others] = picked;
          await pick(page, first, ...others);

          await removePicked(page);

          await expect(covers(page).getByRole("listitem")).toHaveCount(2);
          await expect(volumeLink(page, next)).toBeFocused();
        });
      }

      test("gives the focus to the series' name when its last cover goes with its tab", async ({
        page,
      }) => {
        shelf = new SectionShelf([...volumes(1), ...chapters(2, 3)]);
        await page.goto("/");
        await page.goto(`/series/${SERIES_ID}`);
        await expect(covers(page).getByRole("listitem")).toHaveCount(1);
        await selectByLongPress(page, coverOf(page, 1));

        await removePicked(page);

        await expect(covers(page)).toHaveCount(0);
        await expect(
          page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
        ).toBeFocused();
      });

      for (const [way, leave] of [
        [
          "Cancel",
          (page: Page) =>
            question(page).getByRole("button", { name: "Cancel" }).click(),
        ],
        ["Escape", (page: Page) => page.keyboard.press("Escape")],
        ["Back", (page: Page) => page.goBack()],
      ] as const) {
        test(`removes nothing and keeps the covers picked when ${way} closes the question`, async ({
          page,
        }) => {
          await pick(page, 1, 3);
          await action(page, "Delete").click();
          await expect(question(page)).toBeVisible();

          await leave(page);

          await expect(question(page)).toBeHidden();
          await expect(bar(page)).toBeVisible();
          await expect(pickBox(page, 1)).toBeChecked();
          await expect(pickBox(page, 2)).not.toBeChecked();
          await expect(pickBox(page, 3)).toBeChecked();
          expect(removed).toEqual([]);
        });
      }

      test("asks about the picked covers in sight alone while a book is looked for", async ({
        page,
      }) => {
        await pick(page, 1, 3);
        await page.getByRole("button", { name: "Find a book" }).click();
        await page.getByRole("searchbox", { name: "Find a book" }).fill("3");
        await expect(covers(page).getByRole("listitem")).toHaveCount(1);

        await expect(
          page.getByText("1 selected", { exact: true }),
        ).toBeVisible();
        await action(page, "Delete").click();
        await expect(question(page)).toContainText(
          "1 book leaves your library.",
        );
        await question(page).getByRole("button", { name: "Remove" }).click();

        await expect(question(page)).toBeHidden();
        expect(removed).toEqual([{ targets: books(3), deleteFiles: false }]);
      });

      test("keeps the covers picked when the library refuses to remove them", async ({
        page,
      }) => {
        isRemovalRefused = true;
        await pick(page, 1, 3);
        await action(page, "Delete").click();

        await question(page).getByRole("button", { name: "Remove" }).click();

        await expect(question(page)).toBeHidden();
        await expect(pickBox(page, 1)).toBeChecked();
        await expect(pickBox(page, 3)).toBeChecked();
      });

      test("bookmarks the picked books and ends picking", async ({ page }) => {
        await pick(page, 1, 3);

        await action(page, "Bookmark").click();

        await expect(bar(page)).toHaveCount(0);
        expect(bookmarked).toEqual([shelf.idOf(0), shelf.idOf(2)]);
      });

      test("takes the picked books' bookmarks off, with Undo", async ({
        page,
      }) => {
        isEveryBookBookmarked = true;
        await pick(page, 1, 3);

        await action(page, "Remove bookmark").click();

        await expect(bar(page)).toHaveCount(0);
        await expect
          .poll(() => cleared)
          .toEqual([[shelf.idOf(0), shelf.idOf(2)]]);
        await page.getByRole("button", { name: "Undo" }).click();
        await expect.poll(() => restored).toEqual([CLEARED_BOOKMARKS_RECEIPT]);
      });
    },
  );
}

test.describe(
  "the actions for picked covers on the narrowest Android tablet",
  { tag: "@native" },
  () => {
    test.use({ viewport: NARROWEST });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android tablets");
    });

    for (const textScale of [1, LARGEST_TEXT_SCALE]) {
      test(`stay in sight at text scale ${String(textScale)}`, async ({
        page,
      }) => {
        await setTextScale(page, textScale);
        await pick(page, 1, 3);
        await settle(bar(page));

        for (const name of ACTIONS) {
          const { x, width } = await boxOf(action(page, name));
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x + width).toBeLessThanOrEqual(NARROWEST.width);
        }
        expect(await sidewaysOverflow(page)).toEqual([]);
        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);

test.describe(
  "picking a series' covers on an Android phone on its side",
  { tag: "@native" },
  () => {
    test.use({ viewport: PHONE_ON_ITS_SIDE });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android phones");
    });

    test("offers Mark read, Mark unread, Bookmark and Delete, as on a tablet", async ({
      page,
    }) => {
      await pick(page, 1);

      for (const name of ACTIONS) {
        await expect(action(page, name)).toBeInViewport({ ratio: 1 });
      }
    });

    test("removes only the picked books once asked", async ({ page }) => {
      await pick(page, 1, 3);

      await removePicked(page);

      expect(removed).toEqual([{ targets: books(1, 3), deleteFiles: false }]);
      await expect(volumeLink(page, 4)).toBeFocused();
    });
  },
);

test.describe("picking a series' covers on an iPad", { tag: "@native" }, () => {
  test.use({ viewport: UPRIGHT });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "the iPad");
  });

  test("keeps offering Mark read and Mark unread alone", async ({ page }) => {
    await pick(page, 1);

    const buttons = bar(page).getByRole("button");
    await expect(buttons).toHaveCount(3);
    await expect(buttons.nth(0)).toHaveAccessibleName("Mark read");
    await expect(buttons.nth(1)).toHaveAccessibleName("Mark unread");
    await expect(buttons.nth(2)).toHaveAccessibleName(CLEAR);
  });
});
