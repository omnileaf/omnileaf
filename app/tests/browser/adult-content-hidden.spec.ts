import type { Locator, Page } from "@playwright/test";

import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";

const ADULT_TITLE = "Sample Series 17";
const NORTHERN_SEA = "northern sea";
const CHAPTER_OF_LONG_TITLE = /Letters from Across the Northern Sea/u;
const sample = freshSampleLibraryOn("linux");

const countingBackend: FakeBackend = {
  ...sample.backend,
  libraryView: async () => ({
    ...(await sample.backend.libraryView()),
    showsItemCounts: true,
  }),
};

test.use({ backend: countingBackend });

test.beforeEach(async ({ page }) => {
  sample.startAfresh();
  await serveSampleArt(page);
});

async function chooseTreatment(page: Page, treatment: string): Promise<void> {
  await page.goto("/settings/library/adult-content");
  const choice = page
    .getByRole("radiogroup", { name: "18+ content" })
    .getByRole("radio", { name: treatment, exact: true });
  await choice.click();
  await expect(choice).toBeChecked();
}

async function followInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
  await expect(page).toHaveURL((url) => url.pathname === path);
}

async function chooseTreatmentInApp(
  page: Page,
  treatment: string,
): Promise<void> {
  await followInApp(page, "/settings/library/adult-content");
  const choice = page
    .getByRole("radiogroup", { name: "18+ content" })
    .getByRole("radio", { name: treatment, exact: true });
  await choice.click();
  await expect(choice).toBeChecked();
  await followInApp(page, "/");
}

async function openLibrary(page: Page): Promise<Locator> {
  await page.goto("/");
  const series = page.getByRole("list", { name: "Series" });
  await expect(series).toBeVisible();
  return series;
}

function seriesCount(page: Page, count: number): Locator {
  return page.getByText(`${String(count)} series`, { exact: true }).first();
}

async function search(page: Page, text: string): Promise<Locator> {
  await page.goto("/search");
  await page.getByLabel("Search your library").first().fill(text);
  return page.getByRole("main").getByText(ADULT_TITLE, { exact: true });
}

function nothingMatches(page: Page, text: string): Locator {
  return page.getByRole("heading", { name: `Nothing matches “${text}”` });
}

async function historyTitles(page: Page): Promise<Locator> {
  await page.goto("/history");
  const main = page.getByRole("main");
  await expect(main.getByRole("listitem").first()).toBeVisible();
  return main.getByText(ADULT_TITLE, { exact: true });
}

test.describe("18+ content set to Hide", { tag: "@native" }, () => {
  test("leaves 18+ series out of the library and its count", async ({
    page,
  }) => {
    await openLibrary(page);
    await expect(seriesCount(page, 21)).toBeVisible();

    await chooseTreatment(page, "Hide");
    const series = await openLibrary(page);

    await expect(seriesCount(page, 19)).toBeVisible();
    await expect(
      series.getByRole("link", { name: new RegExp(ADULT_TITLE, "u") }),
    ).toHaveCount(0);
  });

  test("leaves 18+ series out of search", async ({ page }) => {
    await expect(await search(page, ADULT_TITLE)).not.toHaveCount(0);

    await chooseTreatment(page, "Hide");

    await expect(await search(page, ADULT_TITLE)).toHaveCount(0);
    await expect(nothingMatches(page, ADULT_TITLE)).toBeVisible();
  });

  test("leaves the chapters of 18+ series out of search", async ({
    page,
    platform,
  }) => {
    test.skip(
      platform !== "android",
      "chapter titles are listed on Android phones and macOS",
    );
    await sample.backend.editSeriesDetails(sampleSeriesId(19), {
      title: null,
      people: null,
      tags: null,
      summary: null,
      isMarkedAdult: true,
    });
    await search(page, NORTHERN_SEA);
    await expect(page.getByText(/^Chapter titles · 1$/u)).toBeVisible();
    await expect(page.getByText(CHAPTER_OF_LONG_TITLE)).toBeVisible();

    await chooseTreatment(page, "Hide");
    await search(page, NORTHERN_SEA);

    await expect(nothingMatches(page, NORTHERN_SEA)).toBeVisible();
    await expect(page.getByText(CHAPTER_OF_LONG_TITLE)).toHaveCount(0);
  });

  test("leaves 18+ series out of History", async ({ page }) => {
    await expect(await historyTitles(page)).not.toHaveCount(0);

    await chooseTreatment(page, "Hide");

    await expect(await historyTitles(page)).toHaveCount(0);
  });

  test("brings 18+ series back once Show is chosen again, without reloading", async ({
    page,
  }) => {
    await openLibrary(page);
    await page.evaluate(() => {
      document.documentElement.dataset.loadedOnce = "yes";
    });
    await chooseTreatmentInApp(page, "Hide");
    await expect(seriesCount(page, 19)).toBeVisible();

    await chooseTreatmentInApp(page, "Show");

    await expect(seriesCount(page, 21)).toBeVisible();
    await expect(page.locator(":root")).toHaveAttribute(
      "data-loaded-once",
      "yes",
    );
  });
});

const ONLY_ADULT = {
  ...NEW_LIBRARY_LISTING,
  filter: { ...NEW_LIBRARY_LISTING.filter, adult: "only" },
} as const;

function adultOnlyChip(page: Page): Locator {
  return page.getByText("18+ only", { exact: true });
}

function filtersOnLabel(page: Page): Locator {
  return page.getByLabel(/filters? on$/u);
}

test.describe("a saved 18+ only filter", { tag: "@native" }, () => {
  test.beforeEach(async () => {
    await sample.backend.setLibraryListing(ONLY_ADULT);
  });

  for (const treatment of ["Show", "Blur covers"]) {
    test(`shows as an active filter under ${treatment}`, async ({ page }) => {
      await chooseTreatment(page, treatment);

      await openLibrary(page);

      await expect(seriesCount(page, 2)).toBeVisible();
      await expect(adultOnlyChip(page).first()).toBeVisible();
    });
  }

  test("is neither shown nor counted under Hide, and comes back under Show", async ({
    page,
  }) => {
    await chooseTreatment(page, "Hide");
    await openLibrary(page);

    await expect(seriesCount(page, 19)).toBeVisible();
    await expect(adultOnlyChip(page)).toHaveCount(0);
    await expect(filtersOnLabel(page)).toHaveCount(0);
    await chooseTreatment(page, "Show");
    await openLibrary(page);
    await expect(seriesCount(page, 2)).toBeVisible();
    await expect(adultOnlyChip(page).first()).toBeVisible();
  });

  test("is neither shown nor counted in Screenshot mode", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
    });

    await openLibrary(page);

    await expect(seriesCount(page, 19)).toBeVisible();
    await expect(adultOnlyChip(page)).toHaveCount(0);
    await expect(filtersOnLabel(page)).toHaveCount(0);
  });
});
