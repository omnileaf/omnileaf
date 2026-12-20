import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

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

const STRIP_SHELF = new FakeShelf(
  [{ state: "read" }, { state: "started", page: 33 }],
  {},
  64,
);

async function openShelfSeries(
  page: Page,
  stored: Readonly<Record<string, string>>,
): Promise<void> {
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      localStorage.setItem(key, value);
    }
  }, stored);
  await page.goto(`/series/${SERIES_ID}`);
}

test.describe(
  "the continue card of a long strip on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: STRIP_SHELF.backend() });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's series header");
    });

    test("says how far in the chapter is when the series looked like a long strip", async ({
      page,
    }) => {
      await openShelfSeries(page, {
        [`omnileaf.detectedStrip.${SERIES_ID}`]: "strip",
      });

      await expect(continueCard(page)).toContainText(
        `${SERIES_TITLE} v02, halfway`,
      );
    });

    test("says how far in the chapter is when the series is set to read as a long strip", async ({
      page,
    }) => {
      await openShelfSeries(page, {
        [`omnileaf.readingDirection.${SERIES_ID}`]: "longStrip",
      });

      await expect(continueCard(page)).toContainText(
        `${SERIES_TITLE} v02, halfway`,
      );
    });

    test("says how far in the chapter is when new series read as a long strip and the series has no mode of its own", async ({
      page,
    }) => {
      await openShelfSeries(page, {
        "omnileaf.readingMode.newSeries": "longStrip",
      });

      await expect(continueCard(page)).toContainText(
        `${SERIES_TITLE} v02, halfway`,
      );
    });

    test("keeps the page when the series is set to read in pages", async ({
      page,
    }) => {
      await openShelfSeries(page, {
        [`omnileaf.readingDirection.${SERIES_ID}`]: "leftToRight",
        [`omnileaf.detectedStrip.${SERIES_ID}`]: "strip",
      });

      await expect(continueCard(page)).toContainText(
        `${SERIES_TITLE} v02, page 33 of 64`,
      );
    });

    test("keeps the page when nothing says the series reads as a long strip", async ({
      page,
    }) => {
      await openShelfSeries(page, {});

      await expect(continueCard(page)).toContainText(
        `${SERIES_TITLE} v02, page 33 of 64`,
      );
    });
  },
);
