import type { Locator, Page } from "@playwright/test";

import {
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { ipadRows, pickIpadRow } from "./ipad-series-rows.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { isCut, overlappingLines } from "./text-lines.ts";

const BESIDE_ANOTHER_APP = { width: 375, height: 1024 };
const IPAD_SCREEN = { width: 768, height: 1024 };
const SPECIAL = "Summer Short";
const EVERY_KIND = new SectionShelf([
  ...volumes(1, 2, 3),
  ...chapters(13),
  { kind: "special", title: SPECIAL },
]);
const FILED_IN_VOLUMES = new SectionShelf([
  ...chapters(1, 2).map((chapter) => ({ ...chapter, volume: 1 })),
  ...chapters(3).map((chapter) => ({
    ...chapter,
    volume: 2,
    reading: { state: "started" as const, page: 14 },
  })),
  ...chapters(4).map((chapter) => ({ ...chapter, volume: 2 })),
  ...chapters(13),
]);
const VOLUMES_ONLY = new SectionShelf(volumes(1, 2, 3));

testOnlyInItsWebview("ios");
test.use({ platform: "ios" });

function coversOf(page: Page, section: string): Locator {
  return page.getByRole("list", { name: section });
}

function rows(page: Page): Locator {
  return ipadRows(page).getByRole("listitem");
}

function rowOf(page: Page, title: string): Locator {
  return rows(page).filter({
    has: page.getByRole("button", { name: `More for ${title}`, exact: true }),
  });
}

function counted(page: Page, count: string): Locator {
  return page.getByRole("heading", { level: 2, name: count, exact: true });
}

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
  ).toBeVisible();
}

test.describe("a series' books on an iPad", () => {
  test.beforeEach(({ page }) => {
    test.skip(viewportOf(page).width < MEDIUM_MIN_WIDTH, "iPads only");
  });

  test.describe("with a tab for each kind", () => {
    test.use({ backend: EVERY_KIND.backend() });

    test("are rows in every tab", async ({ page }) => {
      await openSeries(page);
      const tabs = page.getByRole("tablist", { name: "Kinds of book" });

      await expect(rows(page)).toHaveText([/Volume 1/, /Volume 2/, /Volume 3/]);
      await expect(coversOf(page, "Volumes")).toHaveCount(0);
      await expect(counted(page, "3 volumes")).toBeVisible();
      await tabs.getByRole("tab", { name: /Specials/u }).click();

      await expect(rows(page)).toHaveText([new RegExp(SPECIAL, "u")]);
      await expect(coversOf(page, "Specials")).toHaveCount(0);
      await expect(counted(page, "1 special")).toBeVisible();
    });
  });

  test.describe("with its volumes in single chapters", () => {
    test.use({ backend: FILED_IN_VOLUMES.backend() });

    test("counts the volumes and says which one each chapter is in", async ({
      page,
    }) => {
      await openSeries(page);

      await expect(
        page.getByRole("tab", { name: "Volumes, 2 books", exact: true }),
      ).toBeVisible();
      await expect(counted(page, "2 volumes")).toBeVisible();
      await expect(rows(page)).toHaveText([
        /Chapter 1\s+In Volume 1 · Unread/u,
        /Chapter 2\s+In Volume 1 · Unread/u,
        /Chapter 3\s+In Volume 2 · Page 14 of 190/u,
        /Chapter 4\s+In Volume 2 · Unread/u,
      ]);
    });
  });

  test.describe("with volumes only", () => {
    test.use({
      backend: VOLUMES_ONLY.backend(),
    });

    test("are rows", async ({ page }) => {
      await openSeries(page);

      await expect(rows(page)).toHaveCount(3);
      await expect(counted(page, "3 books")).toBeVisible();
      await expect(coversOf(page, "Volumes")).toHaveCount(0);
    });

    test("can be marked, bookmarked and deleted once picked", async ({
      page,
    }) => {
      await openSeries(page);
      await pickIpadRow(page, "Volume 1");

      const actions = page.getByRole("group", { name: "Selected books" });
      for (const name of ["Mark read", "Mark unread", "Bookmark", "Delete"]) {
        await expect(
          actions.getByRole("button", { name, exact: true }),
        ).toBeVisible();
      }
    });
  });
});

test.describe("a series' volumes in an iPad window beside another app", () => {
  test.use({
    viewport: BESIDE_ANOTHER_APP,
    screen: IPAD_SCREEN,
    backend: VOLUMES_ONLY.backend(),
  });

  for (const scale of [1, LARGEST_TEXT_SCALE]) {
    test.describe(`in single chapters, with text at ${String(scale * 100)}%`, () => {
      test.use({ backend: FILED_IN_VOLUMES.backend() });

      test("say whole which volume each is in", async ({ page }) => {
        await setTextScale(page, scale);
        await openSeries(page);
        for (const chapter of [1, 2, 3, 4]) {
          const row = rowOf(page, `Chapter ${String(chapter)}`);
          await row.scrollIntoViewIfNeeded();

          expect(await isCut(row.getByText(/^In Volume \d/u))).toBe(false);
          expect(await overlappingLines(row)).toEqual([]);
        }
      });
    });
  }

  test("are rows too", async ({ page }) => {
    await openSeries(page);

    await expect(rows(page)).toHaveCount(3);
    await expect(coversOf(page, "Volumes")).toHaveCount(0);
  });
});
