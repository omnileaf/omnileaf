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

const LIBRARY_URL = /\/$/;
const SERIES_URL = new RegExp(`/series/${SERIES_ID}$`);
const BEFORE_THE_STEP_LANDS = "before the step lands";
/** From the task of the tap to well after the step a closing menu takes, which lands within 30 to 80 ms. */
const MOMENTS = [BEFORE_THE_STEP_LANDS, 0, 5, 16, 40, 100] as const;
/** Longer than any step through history takes to land, so one too many would show. */
const QUIET_MS = 600;
/** Enough for the page to update in the task of a tap, which no step through history can land in. */
const MICROTASKS_TO_UPDATE = 50;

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

interface Backs {
  readonly after: (typeof MOMENTS)[number];
  readonly times?: number;
  /** Something to tap while what the button closes is still closing. */
  readonly thenTap?: Locator;
}

/** Presses Back from inside the page by the name Android's shell calls, since a call from the test would come too late, and lets every step land. Answers whether each Back stayed in the app, as the shell closes the app for one that did not. */
async function clickThenBack(
  button: Locator,
  { after, times = 1, thenTap }: Backs,
): Promise<boolean[]> {
  const next = await thenTap?.elementHandle();
  return button.evaluate(
    async (element, { tapped, wait, presses, quiet, ticks }) => {
      const pass = (time: number): Promise<void> =>
        new Promise((resolve) => {
          setTimeout(resolve, time);
        });
      const updatePage = async (): Promise<void> => {
        for (let tick = 0; tick < ticks; tick += 1) {
          await Promise.resolve();
        }
      };
      (element as HTMLElement).click();
      await updatePage();
      if (tapped !== undefined) {
        (tapped as HTMLElement).click();
        await updatePage();
      }
      if (typeof wait === "number") {
        await pass(wait);
      }
      const stayed: boolean[] = [];
      for (let press = 0; press < presses; press += 1) {
        stayed.push(window.__omnileafStepBack?.() ?? false);
      }
      await pass(quiet);
      return stayed;
    },
    {
      tapped: next,
      wait: after,
      presses: times,
      quiet: QUIET_MS,
      ticks: MICROTASKS_TO_UPDATE,
    },
  );
}

async function expectTheLibrary(page: Page): Promise<void> {
  await expect(page).toHaveURL(LIBRARY_URL);
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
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
      { after: BEFORE_THE_STEP_LANDS, thenTap: more(page, 3) },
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
      { after: BEFORE_THE_STEP_LANDS, times: 2, thenTap: more(page, 3) },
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
        { after: BEFORE_THE_STEP_LANDS, times: backs, thenTap: opener },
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
      { after: BEFORE_THE_STEP_LANDS },
    );

    expect(answers).toEqual([false]);
    await expect(page).toHaveURL(LIBRARY_URL);
  });
});
