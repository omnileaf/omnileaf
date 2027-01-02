import type { Page } from "@playwright/test";

import { KEYBOARD_HEIGHT } from "./android-keyboard.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  settle,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import {
  chapters,
  SectionShelf,
  type ShelvedBook,
  volumes,
} from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { targetsTooSmall } from "./target-sizes.ts";

const PORTRAIT = { width: 800, height: 1280 };
const LANDSCAPE = { width: 1280, height: 800 };
const TABLETS = [PORTRAIT, LANDSCAPE];
const SEARCH_VIEW_HEIGHT = 56;
const READ_VOLUME: ShelvedBook = {
  kind: "volume",
  numbers: { first: 1, last: 1 },
  reading: { state: "read" },
};
const VOLUMES_ONLY = [READ_VOLUME, ...volumes(2, 3)];
const TABBED = [...volumes(1, 2), ...chapters(13, 14)];
const CHAPTERS_ONLY = chapters(1, 2, 3);

async function openSeries(page: Page): Promise<void> {
  await page.goto("/");
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

function findButton(page: Page) {
  return page.getByRole("button", { name: "Find a book" });
}

function findField(page: Page) {
  return page.getByRole("searchbox", { name: "Find a book" });
}

function searchView(page: Page) {
  return page.locator("[data-slot=input-group]", { has: findField(page) });
}

function sortAndFilter(page: Page) {
  return page.getByRole("button", { name: "Sort and filter" });
}

function chapterRows(page: Page) {
  return page
    .getByRole("list", { name: "Books" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("link") });
}

function covers(page: Page) {
  return page.getByRole("list", { name: "Volumes" }).getByRole("link");
}

async function openChapterSheet(page: Page, chapter: string): Promise<void> {
  await page.getByRole("button", { name: `More for ${chapter}` }).click();
  const sheet = page.getByRole("dialog", { name: chapter });
  await expect(sheet).toBeInViewport({ ratio: 1 });
  await expect(
    sheet.getByRole("link", { name: "Start reading" }),
  ).toBeVisible();
  for (const action of ["Mark read", "Bookmark", "Delete"]) {
    await expect(sheet.getByRole("button", { name: action })).toBeVisible();
  }
}

/** Shortens the window as Android does for its keyboard and leaves the device its own height, which `setViewportSize` would shorten too. */
async function showTabletKeyboard(
  page: Page,
  { width, height }: { width: number; height: number },
): Promise<void> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: height - KEYBOARD_HEIGHT,
    screenWidth: width,
    screenHeight: height,
    deviceScaleFactor: 0,
    mobile: true,
  });
  await page.evaluate(() => {
    document.documentElement.toggleAttribute("data-keyboard-shown", true);
  });
}

for (const tablet of TABLETS) {
  test.describe(
    `a series of volumes only on an Android tablet ${String(tablet.width)}px wide`,
    { tag: "@native" },
    () => {
      test.use({
        platform: "android",
        viewport: tablet,
        backend: new SectionShelf(VOLUMES_ONLY).backend(),
      });

      test("heads its covers with the count, Find a book and Sort and filter", async ({
        page,
      }) => {
        await openSeries(page);

        const [title, find, sort, firstCover] = await Promise.all([
          boxOf(page.getByRole("heading", { level: 2, name: "3 volumes" })),
          boxOf(findButton(page)),
          boxOf(sortAndFilter(page)),
          boxOf(covers(page).first()),
        ]);

        expect(
          [title, find, sort].every(
            (part) => part.y + part.height <= firstCover.y,
          ),
        ).toBe(true);
        await expect(findField(page)).toHaveCount(0);
        await expect(page.getByRole("button", { name: /^Sort:/ })).toHaveCount(
          0,
        );
      });

      test("finds a volume from a search bar as wide as its covers", async ({
        page,
      }) => {
        await openSeries(page);

        await findButton(page).click();
        await expect(findField(page)).toBeFocused();
        const [bar, grid] = await Promise.all([
          boxOf(searchView(page)),
          boxOf(page.getByRole("list", { name: "Volumes" })),
        ]);
        await findField(page).fill("2");

        expect(bar.height).toBeCloseTo(SEARCH_VIEW_HEIGHT, 0);
        expect(bar.x).toBeCloseTo(grid.x, 0);
        expect(bar.width).toBeCloseTo(grid.width, 0);
        await expect(covers(page)).toHaveCount(1);
        await expect(covers(page)).toContainText("Volume 2");
      });

      test("closes the search on Back before it leaves the series", async ({
        page,
      }) => {
        await openSeries(page);
        await findButton(page).click();
        await findField(page).fill("2");
        await expect(covers(page)).toHaveCount(1);

        await page.goBack();

        await expect(findField(page)).toHaveCount(0);
        await expect(covers(page)).toHaveCount(3);
        await expect(page).toHaveURL(new RegExp(`/series/${SERIES_ID}$`));
        await page.goBack();
        await expect(page).toHaveURL(/\/$/);
      });

      test("shows only the unread volumes once Sort and filter says Unread", async ({
        page,
      }) => {
        await openSeries(page);
        await expect(covers(page)).toHaveCount(3);

        await sortAndFilter(page).click();
        const choices = page.getByRole("dialog", { name: "Sort and filter" });
        await expect(choices).toBeInViewport({ ratio: 1 });
        const { x, width } = await boxOf(choices);
        expect(x + width / 2).toBeCloseTo(tablet.width / 2, 0);
        const unread = choices.getByRole("radio", {
          name: "Unread",
          exact: true,
        });
        await settle(choices);
        await unread.click();
        await expect(unread).toBeChecked();
        await page.keyboard.press("Escape");

        await expect(choices).toBeHidden();
        await expect(covers(page)).toHaveCount(2);
      });

      test("clears a search with no match from a button large enough to touch", async ({
        page,
      }) => {
        await openSeries(page);
        await findButton(page).click();
        await findField(page).fill("Nothing like it");
        const clear = page.getByRole("button", { name: "Clear the search" });

        await expect(clear).toBeVisible();
        expect(await targetsTooSmall(page)).toEqual([]);
        await clear.click();

        await expect(covers(page)).toHaveCount(3);
      });

      test("keeps the search bar above the keyboard", async ({
        page,
        browserName,
      }) => {
        test.skip(
          browserName !== "chromium",
          "only Chromium can shorten the window without the device",
        );
        await openSeries(page);
        await findButton(page).click();

        await showTabletKeyboard(page, tablet);

        await expect
          .poll(() => page.evaluate(() => window.innerHeight))
          .toBe(tablet.height - KEYBOARD_HEIGHT);
        await expect(findField(page)).toBeFocused();
        await expect(searchView(page)).toBeInViewport({ ratio: 1 });
        await expect(covers(page).first()).toBeInViewport();
        expect(await sidewaysOverflow(page, "body")).toEqual([]);
      });

      for (const colorScheme of ["light", "dark"] as const) {
        test(`has no accessibility violations while finding a book in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await openSeries(page);
          await findButton(page).click();
          await expect(findField(page)).toBeFocused();

          expect(await accessibilityViolations(page)).toEqual([]);
        });
      }
    },
  );

  test.describe(
    `a series with volumes and chapters on an Android tablet ${String(tablet.width)}px wide`,
    { tag: "@native" },
    () => {
      test.use({
        platform: "android",
        viewport: tablet,
        backend: new SectionShelf(TABBED).backend(),
      });

      test("names the chosen kind above the tabs and finds a chapter there", async ({
        page,
      }) => {
        await openSeries(page);
        await expect(
          page.getByRole("heading", { level: 2, name: "2 volumes" }),
        ).toBeVisible();

        await page.getByRole("tab", { name: /Chapters/ }).click();
        await expect(
          page.getByRole("heading", { level: 2, name: "2 chapters" }),
        ).toBeVisible();
        await findButton(page).click();
        await findField(page).fill("14");

        await expect(
          page.getByRole("link", { name: /Chapter 14/ }),
        ).toBeVisible();
        await expect(
          page.getByRole("link", { name: /Chapter 13/ }),
        ).toHaveCount(0);
        await expect(findButton(page)).toHaveCount(1);
        await expect(
          page.getByRole("radiogroup", { name: "Show" }),
        ).toHaveCount(0);
      });

      test("shares the whole column between the phone's underlined tabs", async ({
        page,
      }) => {
        await openSeries(page);
        const tabs = page.getByRole("tablist", { name: "Kinds of book" });
        const [row, grid, first, second] = await Promise.all([
          boxOf(tabs),
          boxOf(page.getByRole("list", { name: "Volumes" })),
          boxOf(tabs.getByRole("tab").first()),
          boxOf(tabs.getByRole("tab").last()),
        ]);

        expect(row.x).toBeCloseTo(grid.x, 0);
        expect(row.width).toBeCloseTo(grid.width, 0);
        expect(first.width).toBeCloseTo(row.width / 2, 0);
        expect(second.width).toBeCloseTo(row.width / 2, 0);
        await expect(tabs).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      });

      test("outlines a tab reached with the keys and not one that was pressed", async ({
        page,
      }) => {
        await openSeries(page);
        const chaptersTab = page.getByRole("tab", { name: /Chapters/ });
        const volumesTab = page.getByRole("tab", { name: /Volumes/ });

        await chaptersTab.click();
        await expect(chaptersTab).toBeFocused();
        await expect(chaptersTab).toHaveCSS("outline-style", "none");

        await page.keyboard.press("ArrowLeft");
        await expect(volumesTab).toBeFocused();
        await expect(volumesTab).toHaveCSS("outline-style", "solid");
      });

      test("lists the chapters in the phone's rows, each with its own sheet", async ({
        page,
      }) => {
        await openSeries(page);
        await page.getByRole("tab", { name: /Chapters/ }).click();

        await expect(chapterRows(page)).toHaveText([
          /Chapter 13/,
          /Chapter 14/,
        ]);
        await expect(page.getByRole("table")).toHaveCount(0);
        await openChapterSheet(page, "Chapter 13");
      });
    },
  );

  test.describe(
    `a series of chapters only on an Android tablet ${String(tablet.width)}px wide`,
    { tag: "@native" },
    () => {
      test.use({
        platform: "android",
        viewport: tablet,
        backend: new SectionShelf(CHAPTERS_ONLY).backend(),
      });

      test("lists the chapters as the phone does, the newest first", async ({
        page,
      }) => {
        await openSeries(page);

        await expect(chapterRows(page)).toHaveText([
          /Chapter 3/,
          /Chapter 2/,
          /Chapter 1/,
        ]);
        await expect(page.getByRole("table")).toHaveCount(0);
        await expect(findButton(page)).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Sort: Newest first" }),
        ).toBeVisible();
        expect(await sidewaysOverflow(page, "body")).toEqual([]);
      });

      test("starts the chapters' names in line with their heading", async ({
        page,
      }) => {
        await openSeries(page);

        const [heading, name] = await Promise.all([
          boxOf(page.getByRole("heading", { name: "3 chapters" })),
          boxOf(chapterRows(page).first().getByText("Chapter 3")),
        ]);

        expect(name.x).toBe(heading.x);
      });

      test("opens the phone's sheet from a chapter's More", async ({
        page,
      }) => {
        await openSeries(page);

        await openChapterSheet(page, "Chapter 2");
      });

      for (const colorScheme of ["light", "dark"] as const) {
        test(`has no accessibility violations among its chapters in the ${colorScheme} theme`, async ({
          page,
        }) => {
          await page.emulateMedia({ colorScheme });
          await openSeries(page);
          await expect(chapterRows(page)).toHaveCount(3);

          expect(await accessibilityViolations(page)).toEqual([]);
          expect(await targetsTooSmall(page)).toEqual([]);
        });
      }
    },
  );
}

test.describe(
  "an Android tablet turned while a volume is being found",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      viewport: PORTRAIT,
      backend: new SectionShelf(VOLUMES_ONLY).backend(),
    });

    test("keeps the search and its match", async ({ page }) => {
      await openSeries(page);
      await findButton(page).click();
      await findField(page).fill("2");
      await expect(covers(page)).toHaveCount(1);

      await page.setViewportSize(LANDSCAPE);

      await expect(findField(page)).toHaveValue("2");
      await expect(covers(page)).toHaveCount(1);
    });
  },
);
