import type { Locator, Page } from "@playwright/test";

import {
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
  viewportOf,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import {
  AT_ONCE,
  clickThenBack,
  type LastTap,
  pressBack,
} from "./shell-backs.ts";

const LIBRARY_URL = /\/$/;
const SERIES_URL = new RegExp(`/series/${SERIES_ID}$`);
/** From the task of the tap to well after the step a closing menu takes, which lands within 30 to 80 ms. */
const MOMENTS = [AT_ONCE, 0, 5, 16, 40, 100] as const;
/** How soon after Back something else is tapped, from before the closing menu's step lands to after Back's own has. */
const TAPS_AFTER_BACK: readonly (Omit<LastTap, "on"> & {
  readonly moment: string;
})[] = [
  { moment: "at once", after: AT_ONCE },
  { moment: "0 ms", after: 0 },
  { moment: "30 ms", after: 30 },
  { moment: "100 ms", after: 100 },
  { moment: "at once, page busy for 300 ms", after: AT_ONCE, busyFor: 300 },
];

const UNREAD_BOOKS = Array.from(
  { length: 6 },
  () => ({ state: "notStarted" }) as const,
);

let shelf = new FakeShelf(UNREAD_BOOKS);

test.beforeEach(() => {
  shelf = new FakeShelf(UNREAD_BOOKS);
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    markBooksUndoable: (books, mark) =>
      shelf.backend().markBooksUndoable(books, mark),
    appInfo: onPlatform("android").backend.appInfo,
    librarySeries: () => ({
      series: [
        {
          id: SERIES_ID,
          localNumber: 1,
          title: SERIES_TITLE,
          bookCount: 6,
          volumeCount: 0,
          chapterCount: 0,
          unreadCount: 6,
          cover: null,
          language: null,
          hasDownloads: false,
          isConnected: true,
          isAdult: false,
          continuesFrom: null,
        },
      ],
      next: null,
    }),
  },
});

function more(page: Page, index: number): Locator {
  return page.getByRole("button", { name: `More for ${shelf.titleOf(index)}` });
}

function menu(page: Page, index: number): Locator {
  return page.getByRole("dialog", { name: shelf.titleOf(index) });
}

async function openMenu(page: Page): Promise<Locator> {
  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(SERIES_TITLE) })
    .click();
  await more(page, 2).click();
  await expect(menu(page, 2)).toBeVisible();
  await framesPassed(page);
  return menu(page, 2);
}

async function expectTheLibrary(page: Page): Promise<void> {
  await expect(page).toHaveURL(LIBRARY_URL);
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
}

function historyTab(page: Page): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "History" });
}

async function expectHistoryOverTheLibrary(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/history$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "History" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  expect(await pressBack(page)).toEqual([true]);
  await expectTheLibrary(page);
}

test.describe("Back while a menu is closing", { tag: "@native" }, () => {
  test.beforeEach(({ page, platform }) => {
    test.skip(platform === "ios", "an iPhone swipes back instead");
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "a book's menu is a sheet on phones",
    );
  });

  for (const after of MOMENTS) {
    const moment = typeof after === "number" ? `${String(after)} ms` : after;

    test(`ends picking and stays on the series for Back after Select (${moment}), and leaves with the next Back`, async ({
      page,
    }) => {
      const sheet = await openMenu(page);

      await clickThenBack(
        sheet.getByRole("button", { name: "Select", exact: true }),
        { after },
      );

      await expect(page).toHaveURL(SERIES_URL);
      await expect(page.getByRole("checkbox")).toHaveCount(0);
      await expect(more(page, 2)).toBeVisible();

      await page.goBack();

      await expect(page).toHaveURL(LIBRARY_URL);
    });

    test(`leaves the series once for Back after a menu closes with nothing after it (${moment})`, async ({
      page,
    }) => {
      const sheet = await openMenu(page);

      await clickThenBack(
        sheet.getByRole("button", { name: "Mark read", exact: true }),
        { after },
      );

      await expectTheLibrary(page);
    });
  }

  test("closes a menu opened while the one before it was closing, and stays on the series", async ({
    page,
  }) => {
    const sheet = await openMenu(page);

    await clickThenBack(
      sheet.getByRole("button", { name: "Mark read", exact: true }),
      { after: AT_ONCE, thenTap: more(page, 3) },
    );

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(SERIES_URL);

    await page.goBack();

    await expectTheLibrary(page);
  });

  test("closes a menu opened while the one before it was closing, and leaves for a second quick Back", async ({
    page,
  }) => {
    const sheet = await openMenu(page);

    await clickThenBack(
      sheet.getByRole("button", { name: "Mark read", exact: true }),
      { after: AT_ONCE, times: 2, thenTap: more(page, 3) },
    );

    await expectTheLibrary(page);
  });

  test("ends picking and then leaves for two quick Backs after Select", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName === "webkit",
      "WebKit makes one step of any two asked for in one task",
    );
    const sheet = await openMenu(page);

    await clickThenBack(
      sheet.getByRole("button", { name: "Select", exact: true }),
      { after: 0, times: 2 },
    );

    await expectTheLibrary(page);
  });

  for (const { backs, stayed } of [
    { backs: 1, stayed: [true] },
    { backs: 2, stayed: [true, false] },
  ]) {
    test(`closes a sheet opened again on the Library while it was closing, and leaves the app only for a second Back (${String(backs)} pressed)`, async ({
      page,
    }) => {
      await page.goto("/");
      const opener = page.getByRole("button", { name: /^Sort and filter/ });
      await opener.click();
      const sheet = page.getByRole("dialog", { name: "Sort and filter" });
      await expect(sheet).toBeVisible();
      await framesPassed(page);

      const answers = await clickThenBack(
        sheet.getByRole("button", { name: /^Show \d+ series$/ }),
        { after: AT_ONCE, times: backs, thenTap: opener },
      );

      expect(answers).toEqual(stayed);
      await expect(sheet).toBeHidden();
      await expect(page).toHaveURL(LIBRARY_URL);
    });
  }

  test("leaves the app for Back on the Library while a sheet closes with nothing after it, as it does once it has closed", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /^Sort and filter/ }).click();
    const sheet = page.getByRole("dialog", { name: "Sort and filter" });
    await expect(sheet).toBeVisible();
    await framesPassed(page);

    const answers = await clickThenBack(
      sheet.getByRole("button", { name: /^Show \d+ series$/ }),
      { after: AT_ONCE },
    );

    expect(answers).toEqual([false]);
    await expect(page).toHaveURL(LIBRARY_URL);
  });

  for (const { moment, ...tap } of TAPS_AFTER_BACK) {
    test(`opens the section tapped after a Back that waits for a closing menu (${moment})`, async ({
      page,
    }) => {
      const sheet = await openMenu(page);

      const answers = await clickThenBack(
        sheet.getByRole("button", { name: "Mark read", exact: true }),
        { after: AT_ONCE, lastTap: { on: historyTab(page), ...tap } },
      );

      expect(answers).toEqual([true]);
      await expectHistoryOverTheLibrary(page);
    });

    test(`opens the section tapped after two Backs, with one menu opened as another closes (${moment})`, async ({
      page,
    }) => {
      const sheet = await openMenu(page);

      const answers = await clickThenBack(
        sheet.getByRole("button", { name: "Mark read", exact: true }),
        {
          after: AT_ONCE,
          times: 2,
          thenTap: more(page, 3),
          lastTap: { on: historyTab(page), ...tap },
        },
      );

      expect(answers).toEqual([true, true]);
      await expectHistoryOverTheLibrary(page);
    });
  }
});
