import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

async function openSeries(page: Page, title: string): Promise<void> {
  await page.goto("/");
  await page
    .getByRole("list", { name: "Series" })
    .getByRole("link", { name: title })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
}

function about(page: Page): Locator {
  return page.getByRole("region", { name: "About this series" });
}

function continueCard(page: Page): Locator {
  return about(page).getByRole("region", {
    name: /^(Continue|Up next|You’ve read)/,
  });
}

test.describe(
  "the top of an Android phone's series page",
  { tag: "@native" },
  () => {
    test.use({ backend: sampleLibraryOn("android") });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's series header");
      await serveSampleArt(page);
    });

    test("names the linked folder and then the series' own folder", async ({
      page,
    }) => {
      await openSeries(page, "Sample Series 01");

      await expect(
        about(page).getByRole("img", { name: "Folder" }),
      ).toBeAttached();
      await expect(about(page)).toContainText(
        "Sample Comics › Sample Series 01",
      );
    });

    test("counts the series' books kind by kind under its name", async ({
      page,
    }) => {
      await openSeries(page, "Sample Series 01");

      await expect(about(page)).toContainText("12 volumes");
      await expect(about(page)).not.toContainText(/\d+ books/);
    });

    test("counts the volumes read on the continue card of a series with volumes", async ({
      page,
    }) => {
      await openSeries(page, "Sample Series 01");

      await expect(continueCard(page)).toContainText(/\d+ of 12 volumes read/);
    });

    test("counts every book read on the continue card of a series of chapters", async ({
      page,
    }) => {
      await openSeries(page, "Sample Series 11");

      await expect(continueCard(page)).toContainText(/\d+ of 154 read/);
    });
  },
);
