import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { expect, test } from "./fixtures.ts";
import {
  backendOn,
  expectNothingReal,
  REAL_NAMES,
  REAL_TAGS,
  SCREENSHOT_MODE_SHORTCUT,
  turnOnScreenshotMode,
} from "./screenshot-mode-names.ts";
import { serveSampleArt } from "./screens.ts";

const RENAME = /^Rename/;
const SAMPLE_TAG = "Letters";
const SAMPLE_CATEGORY = "Sample Category reading";
const NAMES_AND_TAGS = [...REAL_NAMES, ...REAL_TAGS];

async function openTags(page: Page): Promise<void> {
  await page.goto("/settings/library/tags");
  await expect(page.getByText(/^\d+ series$/).first()).toBeVisible();
}

async function openTabs(page: Page): Promise<void> {
  await page.goto("/settings/library/tabs");
  await expect(page.getByText("New chapters").first()).toBeVisible();
}

function categoryMenu(page: Page, name: RegExp | string): Locator {
  return page.getByRole("button", {
    name: typeof name === "string" ? `More for ${name}` : name,
  });
}

function walkOn(platform: Platform): void {
  test.use({ backend: backendOn(platform) });

  test.beforeEach(async ({ page }) => {
    await serveSampleArt(page);
  });

  test.describe("turned on before the app opens", () => {
    test.beforeEach(async ({ page }) => {
      await turnOnScreenshotMode(page);
    });

    test("the tags in Settings offer no way to rename one", async ({
      page,
    }) => {
      await openTags(page);

      await expect(page.getByRole("button", { name: RENAME })).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Delete / }),
      ).not.toHaveCount(0);
      await expectNothingReal(page, "the tags", NAMES_AND_TAGS);
    });

    test("a category's menu in Settings offers no way to rename it", async ({
      page,
    }) => {
      await openTabs(page);

      await categoryMenu(page, /^More for Category \d+$/)
        .first()
        .click();

      await expect(page.getByRole("menu")).toBeVisible();
      await expect(page.getByRole("menuitem", { name: RENAME })).toHaveCount(0);
      await expect(
        page.getByRole("menuitem", { name: /^Delete/ }),
      ).toBeVisible();
    });
  });

  test("renaming a tag closes as it's turned on", async ({ page }) => {
    await openTags(page);
    await page
      .getByRole("button", { name: `Rename ${SAMPLE_TAG}` })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectNothingReal(page, "the tags once turned on", NAMES_AND_TAGS);
  });

  test("renaming a category closes as it's turned on", async ({ page }) => {
    await openTabs(page);
    await categoryMenu(page, SAMPLE_CATEGORY).click();
    await page.getByRole("menuitem", { name: RENAME }).click();
    await expect(page.getByRole("dialog")).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectNothingReal(page, "the tabs once turned on", REAL_NAMES);
  });
}

test.describe(
  "Renaming in Screenshot mode on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's look");
    });

    walkOn("android");
  },
);

test.describe("Renaming in Screenshot mode", () => {
  walkOn("linux");
});
