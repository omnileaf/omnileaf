import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  selectByLongPress,
  settle,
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
const OTHER_SERIES_ID = "0190a3e4-0000-7000-8000-000000000999";
const OTHER_SERIES_TITLE = "Another Series";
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
const WAYS_OUT = [
  {
    way: "the Unread filter hides it",
    takeOut: (page: Page) => showOnly(page, "Unread"),
    bringBack: (page: Page) => showOnly(page, "All"),
  },
  {
    way: "a search hides it",
    takeOut: (page: Page) => lookFor(page, "1"),
    bringBack: (page: Page) => lookFor(page, ""),
  },
  {
    way: "it is unticked",
    takeOut: (page: Page) => pickBox(page, "Volume 2").click(),
    bringBack: (page: Page) => pickBox(page, "Volume 2").click(),
  },
] as const;

type RemovalTargets = Parameters<FakeBackend["removeFromLibrary"]>[0];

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
let isVolumeEmptied = false;
let removed: RemovalTargets[] = [];
let volumeReads: PromiseWithResolvers<undefined>[] = [];
let volumeReadsAsked = 0;
let volumeReadsDone = 0;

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
  isVolumeEmptied = false;
  removed = [];
  volumeReads = [];
  volumeReadsAsked = 0;
  volumeReadsDone = 0;
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: async (id) => {
      const overview = await shelf.backend().seriesOverview(SERIES_ID);
      return id === OTHER_SERIES_ID
        ? { ...overview, id, title: OTHER_SERIES_TITLE }
        : overview;
    },
    seriesBooks: async (id, listing, after) => {
      if (id === OTHER_SERIES_ID) {
        await new Promise(() => undefined);
      }
      const isFirstPage = after === null && listing.volume == null;
      if (listing.volume != null) {
        volumeReadsAsked += 1;
        await (volumeReads[volumeReadsAsked - 1] ?? rest).promise;
        volumeReadsDone += 1;
      } else if (!isFirstPage) {
        await rest.promise;
      }
      if (!isFirstPage && isRestRefused) {
        throw new CommandFailure({
          code: "internal",
          message: "something went wrong inside the app",
        });
      }
      const listed = await shelf.backend().seriesBooks(id, listing, after);
      if (listing.volume != null) {
        return isVolumeEmptied ? { books: [], next: null } : listed;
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
    removeFromLibrary: (targets) => {
      removed = [...removed, [...targets]];
      return { removedSeries: 0, removedBooks: targets.length, files: [] };
    },
  },
});

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" });
}

function pickBox(page: Page, name: string): Locator {
  return covers(page).getByRole("checkbox", { name, exact: true });
}

function tickedBox(page: Page, name: string): Locator {
  return covers(page).getByRole("checkbox", {
    name,
    exact: true,
    checked: true,
  });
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

async function showOnly(page: Page, name: "All" | "Unread"): Promise<void> {
  await page.getByRole("button", { name: "Sort and filter" }).click();
  const sheet = page.getByRole("dialog", { name: "Sort and filter" });
  const choice = sheet.getByRole("radio", { name, exact: true });
  await settle(sheet);
  await choice.click();
  await expect(choice).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
}

async function lookFor(page: Page, words: string): Promise<void> {
  const field = page.getByRole("searchbox", { name: "Find a book" });
  if (!(await field.isVisible())) {
    await page.getByRole("button", { name: "Find a book" }).click();
  }
  await field.fill(words);
}

async function press(page: Page, action: string): Promise<void> {
  await page
    .getByRole("group", { name: "Selected books" })
    .getByRole("button", { name: action, exact: true })
    .click();
}

/** Picks the second volume, two of whose five books are on the page. */
async function pickVolumeTwo(page: Page): Promise<void> {
  await page.goto("/");
  await expect(heading(page, "Library")).toBeVisible();
  await followInApp(page, `/series/${SERIES_ID}`);
  await expect(heading(page, SERIES_TITLE)).toBeVisible();
  await expect(covers(page).getByRole("listitem")).toHaveCount(2);
  await selectByLongPress(page, covers(page).getByRole("listitem").nth(1));
  await expect(pickBox(page, "Volume 2")).toBeChecked();
}

async function pressOnVolumeTwo(page: Page, action: string): Promise<void> {
  await pickVolumeTwo(page);
  await press(page, action);
}

async function pressOnBothVolumes(page: Page, action: string): Promise<void> {
  await pickVolumeTwo(page);
  await pickBox(page, "Volume 1").click();
  await expect(pickBox(page, "Volume 1")).toBeChecked();
  await press(page, action);
}

async function readTheRest(page: Page): Promise<void> {
  rest.resolve(undefined);
  await expect.poll(() => volumeReadsDone).toBe(1);
  await framesPassed(page);
}

/** Presses Delete on the second volume, then on the first as well, and answers the later press first. */
async function pressDeleteTwice(page: Page): Promise<void> {
  volumeReads = [
    Promise.withResolvers<undefined>(),
    Promise.withResolvers<undefined>(),
  ];
  await pressOnVolumeTwo(page, "Delete");
  await expect.poll(() => volumeReadsAsked).toBe(1);
  await pickBox(page, "Volume 1").click();
  await expect(pickBox(page, "Volume 1")).toBeChecked();
  await press(page, "Delete");
  await expect.poll(() => volumeReadsAsked).toBe(2);
  volumeReads[1]?.resolve(undefined);
  await expect(question(page)).toContainText("6 books leave your library.");
}

async function answerFirstPress(page: Page): Promise<void> {
  volumeReads[0]?.resolve(undefined);
  await expect.poll(() => volumeReadsDone).toBe(2);
  await framesPassed(page);
}

async function remove(page: Page): Promise<void> {
  await question(page).getByRole("button", { name: "Remove" }).click();
  await expect(question(page)).toBeHidden();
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

    test("is bookmarked when another series is opened at once", async ({
      page,
    }) => {
      await pressOnVolumeTwo(page, "Bookmark");

      await stopPicking(page);
      await followInApp(page, `/series/${OTHER_SERIES_ID}`);
      await expect(heading(page, OTHER_SERIES_TITLE)).toBeVisible();
      rest.resolve(undefined);

      await expect.poll(() => bookmarked).toEqual(volumeTwo());
      await framesPassed(page);
      await expect(notice(page, "Couldn’t keep the bookmark")).toHaveCount(0);
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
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

    for (const { way, takeOut, bringBack } of WAYS_OUT) {
      test(`is left out of Delete's question when ${way} before they load`, async ({
        page,
      }) => {
        await pressOnBothVolumes(page, "Delete");

        await takeOut(page);
        await expect(tickedBox(page, "Volume 2")).toHaveCount(0);
        await expect(tickedBox(page, "Volume 1")).toHaveCount(1);
        await readTheRest(page);

        await expect(question(page)).toContainText(
          "1 book leaves your library.",
        );
        await remove(page);
        expect(removed).toEqual([[{ kind: "book", id: shelf.idOf(0) }]]);
      });

      test(`is asked about by Delete when ${way} and it comes back before they load`, async ({
        page,
      }) => {
        await pressOnBothVolumes(page, "Delete");

        await takeOut(page);
        await expect(tickedBox(page, "Volume 2")).toHaveCount(0);
        await bringBack(page);
        await expect(tickedBox(page, "Volume 2")).toHaveCount(1);
        await readTheRest(page);

        await expect(question(page)).toContainText(
          "6 books leave your library.",
        );
        await remove(page);
        expect(removed).toEqual([
          [shelf.idOf(0), ...volumeTwo()].map((id) => ({ kind: "book", id })),
        ]);
      });

      for (const { action, mark } of MARKS) {
        test(`takes ${action} through when ${way} before they load`, async ({
          page,
        }) => {
          await pressOnBothVolumes(page, action);

          await takeOut(page);
          await expect(tickedBox(page, "Volume 2")).toHaveCount(0);
          rest.resolve(undefined);

          await expect
            .poll(() => shelf.marked)
            .toEqual([{ books: [shelf.idOf(0), ...volumeTwo()], mark }]);
        });
      }

      test(`is bookmarked when ${way} before they load`, async ({ page }) => {
        await pressOnBothVolumes(page, "Bookmark");

        await takeOut(page);
        await expect(tickedBox(page, "Volume 2")).toHaveCount(0);
        rest.resolve(undefined);

        await expect
          .poll(() => bookmarked)
          .toEqual([shelf.idOf(0), ...volumeTwo()]);
      });
    }

    for (const { way, takeOut } of WAYS_OUT) {
      test(`alone is not asked about by Delete when ${way} before they load`, async ({
        page,
      }) => {
        await pressOnVolumeTwo(page, "Delete");

        await takeOut(page);
        await expect(tickedBox(page, "Volume 2")).toHaveCount(0);
        await readTheRest(page);

        await expect(question(page)).toHaveCount(0);
      });
    }

    test("counts a book once that moves into it from another picked volume", async ({
      page,
    }) => {
      await pressOnBothVolumes(page, "Mark read");

      shelf = new SectionShelf([
        ...chaptersOf(2, VOLUME_TWO.length + 1),
        ...chaptersOf(3, 2),
        { kind: "special", title: "Extra.cbz" },
      ]);
      rest.resolve(undefined);

      await expect(notice(page, "Marked 6 books read")).toBeVisible();
      expect(shelf.marked).toEqual([
        { books: [shelf.idOf(0), ...volumeTwo()], mark: "read" },
      ]);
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

      test(`says so when ${action} finds none left in it`, async ({ page }) => {
        await pressOnVolumeTwo(page, action);

        isVolumeEmptied = true;
        rest.resolve(undefined);

        await expect(notice(page, said)).toBeVisible();
        expect(shelf.marked).toEqual([]);
        expect(bookmarked).toEqual([]);
      });
    }

    test("leaves the other picked volume to be marked when none are left in it", async ({
      page,
    }) => {
      await pressOnBothVolumes(page, "Mark read");

      isVolumeEmptied = true;
      rest.resolve(undefined);

      await expect(notice(page, "Marked 1 book read")).toBeVisible();
      expect(shelf.marked).toEqual([{ books: [shelf.idOf(0)], mark: "read" }]);
    });

    test("is asked about once when Delete is pressed twice", async ({
      page,
    }) => {
      await pressDeleteTwice(page);

      await answerFirstPress(page);

      await expect(question(page)).toContainText("6 books leave your library.");
      await remove(page);
      expect(removed).toEqual([
        [shelf.idOf(0), ...volumeTwo()].map((id) => ({ kind: "book", id })),
      ]);
    });

    test("is not asked about again after Cancel by an earlier press of Delete", async ({
      page,
    }) => {
      await pressDeleteTwice(page);
      await question(page).getByRole("button", { name: "Cancel" }).click();
      await expect(question(page)).toBeHidden();

      await answerFirstPress(page);

      await expect(question(page)).toHaveCount(0);
      expect(removed).toEqual([]);
    });

    for (const { way, takeBack } of [
      { way: "Back takes Delete back", takeBack: stopPicking },
      {
        way: "nothing is picked any more",
        takeBack: (page: Page) => pickBox(page, "Volume 2").click(),
      },
    ]) {
      test(`says nothing when they can't be read once ${way}`, async ({
        page,
      }) => {
        await pressOnVolumeTwo(page, "Delete");

        await takeBack(page);
        await expect(covers(page).getByRole("checkbox")).toHaveCount(0);
        isRestRefused = true;
        await readTheRest(page);

        await expect(
          page.getByText(
            "Couldn’t load the books in this series. Try again later.",
          ),
        ).toBeVisible();
        await expect(
          notice(page, "Couldn’t remove them. Try again."),
        ).toHaveCount(0);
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
