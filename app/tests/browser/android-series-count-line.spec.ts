import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { expect, test } from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { sampleSeries } from "./series-catalog.ts";
import {
  choose,
  openViewOptions,
  VIEW_WITH_COUNTS_UNDER_COVERS,
} from "./view-options.ts";

const COUNTS_SWITCH = "Volumes and chapters";

let storedView: LibraryView = DEFAULT_LIBRARY_VIEW;

function seriesTile(page: Page, title: string) {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .filter({ hasText: title });
}

function drawnLine(page: Page, title: string, words: string) {
  return seriesTile(page, title).locator("p", { hasText: words });
}

test.describe(
  "The count under each series name on Android",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...sampleLibraryOn("android"),
        libraryView: () => storedView,
        setLibraryView: (view) => {
          storedView = view;
          return null;
        },
      },
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android counts volumes and chapters");
      storedView = DEFAULT_LIBRARY_VIEW;
      await serveSampleArt(page);
    });

    test("counts volumes and chapters as the folder has them", async ({
      page,
    }) => {
      storedView = VIEW_WITH_COUNTS_UNDER_COVERS;
      await page.goto("/");

      await expect(
        drawnLine(page, "Sample Series 01", "12 volumes"),
      ).toBeVisible();
      await expect(
        drawnLine(page, "Sample Series 11", "154 chapters"),
      ).toBeVisible();
      await expect(drawnLine(page, "Sample Series 01", "books")).toHaveCount(0);
    });

    test("draws only each series' title under its cover until the option is on", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(
        drawnLine(page, "Sample Series 01", "Sample Series 01"),
      ).toBeVisible();
      await expect(drawnLine(page, "Sample Series 01", "volumes")).toHaveCount(
        0,
      );
      await expect(drawnLine(page, "Sample Series 11", "chapters")).toHaveCount(
        0,
      );
      const options = await openViewOptions(page);
      await expect(
        options.getByRole("switch", { name: COUNTS_SWITCH }),
      ).not.toBeChecked();
    });

    test("draws the counts under the covers once View options turns them on, and keeps them after a reload", async ({
      page,
    }) => {
      await page.goto("/");
      const options = await openViewOptions(page);

      await choose(options, COUNTS_SWITCH);

      await expect(
        drawnLine(page, "Sample Series 01", "12 volumes"),
      ).toBeVisible();
      await page.reload();
      await expect(
        drawnLine(page, "Sample Series 01", "12 volumes"),
      ).toBeVisible();
    });

    for (const [state, view] of [
      ["off", DEFAULT_LIBRARY_VIEW],
      ["on", VIEW_WITH_COUNTS_UNDER_COVERS],
    ] as const) {
      test(`keeps the counts in each list row while the option is ${state}`, async ({
        page,
      }) => {
        storedView = { ...view, display: "list" };
        await page.goto("/");

        await expect(seriesTile(page, "Sample Series 01")).toContainText(
          "12 volumes",
        );
      });
    }
  },
);

const RANGE_FILE_SERIES = [
  {
    title: "Sample Series 0001",
    bookCount: 3,
    volumeCount: 5,
    chapterCount: 0,
    line: "5 volumes",
  },
  {
    title: "Sample Series 0002",
    bookCount: 15,
    volumeCount: 3,
    chapterCount: 12,
    line: "3 volumes · 12 chapters",
  },
  {
    title: "Sample Series 0003",
    bookCount: 1,
    volumeCount: 1,
    chapterCount: 0,
    line: "1 volume",
  },
] as const;

test.describe(
  "The count under a series that holds a file of several volumes on Android",
  { tag: "@native" },
  () => {
    const series = sampleSeries(RANGE_FILE_SERIES.length).map((one, index) => ({
      ...one,
      bookCount: RANGE_FILE_SERIES[index]?.bookCount ?? 0,
      volumeCount: RANGE_FILE_SERIES[index]?.volumeCount ?? 0,
      chapterCount: RANGE_FILE_SERIES[index]?.chapterCount ?? 0,
    }));

    test.use({
      backend: {
        ...sampleLibraryOn("android"),
        libraryView: () => VIEW_WITH_COUNTS_UNDER_COVERS,
        librarySeries: () => ({ series, next: null }),
        librarySeriesCount: () => series.length,
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android counts volumes and chapters");
    });

    for (const { title, line } of RANGE_FILE_SERIES) {
      test(`says "${line}" under ${title} by the volume numbers its books hold`, async ({
        page,
      }) => {
        await page.goto("/");

        await expect(drawnLine(page, title, line)).toBeVisible();
      });
    }
  },
);
