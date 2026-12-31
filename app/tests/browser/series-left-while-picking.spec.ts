import type { Locator, Page } from "@playwright/test";

import {
  expect,
  EXPANDED_MIN_WIDTH,
  MEDIUM_MIN_WIDTH,
  selectByLongPress,
  test,
  viewportOf,
} from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const DESTINATIONS = [
  { name: "Library", path: "/", wideHeading: "Library" },
  { name: "Browse", path: "/browse", wideHeading: "Browse" },
  { name: "History", path: "/history", wideHeading: "History" },
  { name: "Settings", path: /\/settings/, wideHeading: "General" },
] as const;

const TABLETS = [
  { shape: "an upright", viewport: { width: 768, height: 1024 } },
  { shape: "a sideways", viewport: { width: 1180, height: 820 } },
] as const;

test.use({ backend: new SectionShelf(volumes(1, 2, 3)).backend() });

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" });
}

async function pickACover(page: Page): Promise<void> {
  await page.goto("/");
  await expect(heading(page, "Library")).toBeVisible();
  await followInApp(page, `/series/${SERIES_ID}`);
  await expect(heading(page, SERIES_TITLE)).toBeVisible();
  await covers(page).scrollIntoViewIfNeeded();
  await selectByLongPress(page, covers(page).getByRole("listitem").first());
  await expect(
    covers(page).getByRole("checkbox", { name: "Volume 1", exact: true }),
  ).toBeChecked();
}

function leavesFromEverywhere(): void {
  test.beforeEach(({ page, platform }) => {
    test.skip(
      platform === undefined && viewportOf(page).width < EXPANDED_MIN_WIDTH,
      "narrower windows list books in rows",
    );
  });

  for (const { name, path, wideHeading } of DESTINATIONS) {
    test(`opens ${name} from the main navigation`, async ({
      page,
      platform,
    }) => {
      test.skip(
        platform === "android" && viewportOf(page).width < MEDIUM_MIN_WIDTH,
        "an Android phone puts the bar away while picking",
      );
      await pickACover(page);

      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name, exact: true })
        .click();

      const isWide = viewportOf(page).width >= EXPANDED_MIN_WIDTH;
      await expect(heading(page, isWide ? wideHeading : name)).toBeVisible();
      await expect(page).toHaveURL(path);
    });
  }

  test("stops picking on Back, and goes to the library on the next one", async ({
    page,
  }) => {
    await pickACover(page);

    await page.goBack();
    await expect(covers(page).getByRole("checkbox")).toHaveCount(0);
    await expect(heading(page, SERIES_TITLE)).toBeVisible();
    await page.goBack();

    await expect(heading(page, "Library")).toBeVisible();
    await expect(page).toHaveURL("/");
  });

  test("goes to the library from the link back to it", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "an iPhone and an iPad have the link");
    await pickACover(page);

    await page.getByRole("link", { name: "Back to the library" }).click();

    await expect(heading(page, "Library")).toBeVisible();
    await expect(page).toHaveURL("/");
  });
}

test.describe(
  "a series left with a cover picked",
  { tag: "@native" },
  leavesFromEverywhere,
);

for (const { shape, viewport } of TABLETS) {
  test.describe(
    `a series left with a cover picked on ${shape} tablet`,
    { tag: "@native" },
    () => {
      test.use({ viewport });
      test.beforeEach(({ platform }) => {
        test.skip(platform === undefined, "tablets with a look of their own");
      });

      leavesFromEverywhere();
    },
  );
}
