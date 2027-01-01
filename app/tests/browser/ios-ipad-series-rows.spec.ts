import type { Locator, Page } from "@playwright/test";

import {
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { ipadRows, pickIpadRow } from "./ipad-series-rows.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const BESIDE_ANOTHER_APP = { width: 375, height: 1024 };
const IPAD_SCREEN = { width: 768, height: 1024 };
const SPECIAL = "Summer Short";
const EVERY_KIND = new SectionShelf([
  ...volumes(1, 2, 3),
  ...chapters(13),
  { kind: "special", title: SPECIAL },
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
      await tabs.getByRole("tab", { name: /Specials/u }).click();

      await expect(rows(page)).toHaveText([new RegExp(SPECIAL, "u")]);
      await expect(coversOf(page, "Specials")).toHaveCount(0);
    });
  });

  test.describe("with volumes only", () => {
    test.use({
      backend: VOLUMES_ONLY.backend(),
    });

    test("are rows", async ({ page }) => {
      await openSeries(page);

      await expect(rows(page)).toHaveCount(3);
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

  test("are rows too", async ({ page }) => {
    await openSeries(page);

    await expect(rows(page)).toHaveCount(3);
    await expect(coversOf(page, "Volumes")).toHaveCount(0);
  });
});
