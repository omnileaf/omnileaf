import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryDisplay,
  type LibraryGrouping,
  type LibraryView,
  type Platform,
} from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import {
  coverRequestsOf,
  expectNothingReal,
  REAL_NAMES,
  REAL_TAGS,
  SCREENSHOT_MODE_SHORTCUT,
  shownCoverCount,
  turnOnScreenshotMode,
  walkDown,
  withSampleCategoryNames,
} from "./screenshot-mode-names.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const SERIES_WITH_EVERYTHING = 4;
const SERIES_WALKED = [SERIES_WITH_EVERYTHING, 11, 19, 20, 21] as const;
const DISPLAYS: readonly LibraryDisplay[] = [
  "grid",
  "compact",
  "covers",
  "list",
];
const GROUPINGS: readonly LibraryGrouping[] = [
  "none",
  "category",
  "folder",
  "creator",
];

function backendViewing(
  platform: Platform,
  view: () => LibraryView,
): FakeBackend {
  return {
    ...withSampleCategoryNames(sampleLibraryOn(platform)),
    libraryView: view,
    setLibraryView: () => null,
  };
}

function backendLettingAnAdultSeriesThrough(platform: Platform): FakeBackend {
  const sample = sampleLibraryOn(platform);
  return {
    ...sample,
    libraryAdultContent: () => ({ treatment: "blur", countsAgeRatings: true }),
    librarySeries: async (...asked) => {
      const listed = await sample.librarySeries(...asked);
      return {
        ...listed,
        series: listed.series.map((series, index) =>
          index === 0 ? { ...series, isAdult: true } : series,
        ),
      };
    },
  };
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
  await expect(page.getByText(/Series \d{2,3}/).first()).toBeVisible();
}

async function openSeries(page: Page, number: number): Promise<void> {
  await page.goto(`/series/${sampleSeriesId(number)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /^Series \d{2,3}$/,
  );
}

async function showDetails(page: Page): Promise<void> {
  const details = page.getByRole("button", { name: "Details", exact: true });
  if ((await details.count()) > 0) {
    await details.first().click();
  }
}

const LIBRARY_VIEWS_WALKED: readonly {
  readonly display: LibraryDisplay;
  readonly groupBy: LibraryGrouping;
}[] = [
  ...GROUPINGS.map((groupBy) => ({ display: "grid" as const, groupBy })),
  ...DISPLAYS.filter((display) => display !== "grid").map((display) => ({
    display,
    groupBy: "creator" as const,
  })),
];

function walkOn(platform: Platform): void {
  let view: LibraryView = DEFAULT_LIBRARY_VIEW;

  test.use({ backend: backendViewing(platform, () => view) });

  test.beforeEach(async ({ page }) => {
    view = { ...DEFAULT_LIBRARY_VIEW, showsContinueRow: true };
    await serveSampleArt(page);
  });

  test.describe("turned on before the app opens", () => {
    test.beforeEach(async ({ page }) => {
      await turnOnScreenshotMode(page);
    });

    for (const { display, groupBy } of LIBRARY_VIEWS_WALKED) {
      test(`the library in the ${display} display grouped by ${groupBy} shows no real name or cover`, async ({
        page,
      }) => {
        view = { ...view, display, groupBy };
        const coverRequests = coverRequestsOf(page);

        await openLibrary(page);
        await walkDown(page, `${display} by ${groupBy}`, REAL_NAMES);

        expect(coverRequests).toEqual([]);
      });
    }

    test("a writer's group in the library opens no page naming the writer", async ({
      page,
    }) => {
      view = { ...view, groupBy: "creator" };

      await openLibrary(page);

      await expect(
        page.getByRole("heading", { level: 2, name: /^Writer \d{2,3}$/ }),
      ).not.toHaveCount(0);
      await expect(page.locator("main a[href*='/creator/']")).toHaveCount(0);
    });

    test.describe("with an 18+ series let through", () => {
      test.use({ backend: backendLettingAnAdultSeriesThrough(platform) });

      test("veils its stand-in cover and names its stand-in", async ({
        page,
      }) => {
        const coverRequests = coverRequestsOf(page);

        await openLibrary(page);

        await expect(
          page.getByRole("button", {
            name: /^Show the cover of Series \d{2,3}$/,
          }),
        ).toHaveCount(1);
        await expectNothingReal(page, "the veiled library", REAL_NAMES);
        expect(coverRequests).toEqual([]);
      });
    });

    for (const number of SERIES_WALKED) {
      test(`series ${String(number)}'s page shows no real name or cover`, async ({
        page,
      }) => {
        const coverRequests = coverRequestsOf(page);

        await openSeries(page, number);
        await showDetails(page);
        await walkDown(page, `series ${String(number)}`, [
          ...REAL_NAMES,
          ...REAL_TAGS,
        ]);

        expect(coverRequests).toEqual([]);
      });
    }
  });

  test("the library grouped by writer swaps names and covers as it's turned on and off", async ({
    page,
  }) => {
    view = { ...view, groupBy: "creator" };
    await page.goto("/");
    await expect(page.getByText(/Sample Series \d+/).first()).toBeVisible();
    await expect.poll(() => shownCoverCount(page)).toBeGreaterThan(0);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
    const coverRequests = coverRequestsOf(page);
    await expect(page.getByText(/^Series \d{2,3}$/).first()).toBeVisible();

    await expectNothingReal(page, "the library once turned on", REAL_NAMES);
    expect(coverRequests).toEqual([]);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(page.getByText(/Sample Series \d+/).first()).toBeVisible();
    await expect.poll(() => shownCoverCount(page)).toBeGreaterThan(0);
  });

  test("a series' page swaps names and its cover as it's turned on and off", async ({
    page,
  }) => {
    await page.goto(`/series/${sampleSeriesId(SERIES_WITH_EVERYTHING)}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /Sample Series \d+/,
    );
    await expect.poll(() => shownCoverCount(page)).toBeGreaterThan(0);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
    const coverRequests = coverRequestsOf(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /^Series \d{2,3}$/,
    );

    await expectNothingReal(page, "the series page once turned on", [
      ...REAL_NAMES,
      ...REAL_TAGS,
    ]);
    expect(coverRequests).toEqual([]);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /Sample Series \d+/,
    );
    await expect.poll(() => shownCoverCount(page)).toBeGreaterThan(0);
  });
}

test.describe("Screenshot mode on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "the Android phone's look");
  });

  walkOn("android");
});

test.describe("Screenshot mode", () => {
  walkOn("linux");
});
