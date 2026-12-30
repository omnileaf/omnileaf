import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  bookId,
  entry,
  seriesTitle,
  THURSDAY_EVENING,
} from "./history-entries.ts";
import { fingerOn } from "./touch-finger.ts";

const FINGER_STEPS = 8;
const FINGER_START = 0.85;
const SHORT_SWIPE = 0.3;
const FULL_SWIPE = 0.7;

const HOME = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/data/Omnileaf",
  isAvailable: true,
} as const;
const COMICS = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location: "/data/Comics",
  isAvailable: true,
} as const;
const MANGA = {
  id: "3",
  kind: "linked",
  name: "Manga",
  location: "/data/Manga",
  isAvailable: true,
} as const;

/** Swipes with a real touch in Chromium, and with the page's own pointer events in WebKit, which takes no touch from a test. */
async function swipe(
  page: Page,
  browserName: string,
  row: Locator,
  share: number,
): Promise<void> {
  const box = await boxOf(row);
  const finger = await fingerOn(
    page,
    browserName,
    { x: box.x + box.width * FINGER_START, y: box.y + box.height / 2 },
    { steps: FINGER_STEPS, afterEachMove: () => framesPassed(page) },
  );
  await finger.to(-box.width * share);
  await finger.release();
}

test.beforeEach(({ page, hasTouch }) => {
  test.skip(
    !hasTouch || viewportOf(page).width >= MEDIUM_MIN_WIDTH,
    "an iPhone's rows",
  );
});

function notice(page: Page): Locator {
  return page.locator("[data-sonner-toast]");
}

test.describe("a folder of an iPhone's first launch", () => {
  let removed: string[] = [];
  const backend: FakeBackend = {
    ...DEFAULT_BACKEND,
    ...onPlatform("ios").backend,
    firstLaunchFinished: () => false,
    libraryFolders: () => ({
      folders: [
        HOME,
        ...[COMICS, MANGA].filter(({ id }) => !removed.includes(id)),
      ],
      next: null,
    }),
    libraryFolderBookCount: () => 38,
    libraryFolderVisibleBookCount: () => 38,
    folderSeriesCount: () => 32,
    removeLibraryFolder: (id) => {
      removed.push(id);
      return null;
    },
  };
  test.use({ backend });

  function rowOf(page: Page, name: string): Locator {
    return page
      .getByRole("region", { name: "Folders" })
      .locator("[data-swiped]")
      .filter({ hasText: name });
  }

  test.beforeEach(async ({ page }) => {
    removed = [];
    await page.goto("/first-launch");
    await page.getByRole("button", { name: "Get started" }).tap();
    await page.getByRole("button", { name: "Continue" }).tap();
    await expect(rowOf(page, "Comics")).toBeVisible();
    await settle(page.getByRole("main"));
  });

  test("uncovers Remove by a short swipe, and takes the folder out from it", async ({
    page,
    browserName,
  }) => {
    await swipe(page, browserName, rowOf(page, "Comics"), SHORT_SWIPE);
    await settle(page.getByRole("main"));
    await expect(page.getByText("Comics removed")).toHaveCount(0);

    await page.getByRole("button", { name: "Remove Comics" }).tap();

    await expect(rowOf(page, "Comics")).toHaveCount(0);
    await expect(rowOf(page, "Manga")).toBeVisible();
    await settle(notice(page));
    await notice(page).getByRole("button", { name: "Undo" }).tap();
    await expect(rowOf(page, "Comics")).toBeVisible();
    expect(removed).toEqual([]);
  });

  test("leaves the library by a full swipe, once its notice is gone", async ({
    page,
    browserName,
  }) => {
    await swipe(page, browserName, rowOf(page, "Manga"), FULL_SWIPE);

    await expect(rowOf(page, "Manga")).toHaveCount(0);
    await expect(rowOf(page, "Comics")).toBeVisible();
    await settle(notice(page));
    await notice(page).getByRole("button", { name: "Dismiss" }).tap();
    await expect.poll(() => removed).toEqual([MANGA.id]);
  });
});

test.describe("a book in an iPhone's History", () => {
  const BOOKS = [4, 7].map((number) =>
    entry(number, "2026-10-08T21:40:00Z", { state: "end" }),
  );
  let removed: string[] = [];
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      ...onPlatform("ios").backend,
      readingHistory: () => ({
        entries: BOOKS.filter(({ book }) => !removed.includes(book)),
        next: null,
      }),
      removeFromHistory: (book) => {
        removed.push(book);
        return null;
      },
    },
  });

  function bookRow(page: Page, number: number): Locator {
    return page
      .getByRole("main")
      .getByRole("listitem")
      .filter({ hasText: seriesTitle(number) });
  }

  test.beforeEach(async ({ page }) => {
    removed = [];
    await page.clock.setFixedTime(THURSDAY_EVENING);
    await page.goto("/history");
    await expect(bookRow(page, 7)).toBeVisible();
    await settle(page.getByRole("main"));
  });

  test("leaves History by a full swipe, without opening the book", async ({
    page,
    browserName,
  }) => {
    await swipe(
      page,
      browserName,
      bookRow(page, 7).locator("[data-swiped]"),
      FULL_SWIPE,
    );

    await expect(bookRow(page, 7)).toHaveCount(0);
    await expect(bookRow(page, 4)).toBeVisible();
    await expect(page).toHaveURL(/\/history$/u);
    expect(removed).toEqual([bookId(7)]);
  });

  test("keeps the menu closed when the swipe starts on its button", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "only Chromium takes a real touch");
    const row = bookRow(page, 7);
    const more = await boxOf(row.getByRole("button", { name: /^More for/u }));
    const finger = await fingerOn(
      page,
      browserName,
      { x: more.x + more.width / 2, y: more.y + more.height / 2 },
      { steps: FINGER_STEPS, afterEachMove: () => framesPassed(page) },
    );

    await finger.to(-(await boxOf(row)).width * SHORT_SWIPE);
    await finger.release();
    await settle(page.getByRole("main"));

    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page).toHaveURL(/\/history$/u);
    expect(removed).toEqual([]);
    await row.getByRole("button", { name: /^Remove/u }).tap();
    await expect(row).toHaveCount(0);
  });
});
