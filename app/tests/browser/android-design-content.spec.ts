import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { expect, test } from "./fixtures.ts";
import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { VIEW_WITH_COUNTS_UNDER_COVERS } from "./view-options.ts";

const DESIGN_CONTENT = { content: "designs" };
const THIRD_VOLUME = sampleBookId(4, 3);

test.describe(
  "The sample library with the content the designs draw, on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      await serveSampleArt(page);
    });

    test.use({ backend: sampleLibraryOn("android", DESIGN_CONTENT) });

    test("draws the twelve series of the Library, from Series 01 to Series 12", async ({
      page,
    }) => {
      await page.goto("/");

      const tiles = page
        .getByRole("list", { name: "Series" })
        .getByRole("listitem");

      await expect(
        page.locator("main header [data-slot=series-count]"),
      ).toHaveText("12 series");
      await expect(tiles.first()).toContainText("Sample Series 01");
      await expect(tiles.last()).toContainText("Sample Series 12");
    });

    test("opens Series 04 on Volume 3, page 14 of 192", async ({ page }) => {
      await page.goto(`/series/${sampleSeriesId(4)}`);

      await expect(
        page.getByRole("region", { name: "Continue" }),
      ).toContainText("Volume 3, page 14 of 192");
    });

    test("heads History with Series 04 at page 14 of 192", async ({ page }) => {
      await page.goto("/history");

      const first = page.getByRole("listitem").first();

      await expect(first).toContainText("Sample Series 04");
      await expect(first).toContainText("page 14 of 192");
    });

    test("opens the reader on page 14 of 192", async ({ page }) => {
      await page.goto(`/read/${THIRD_VOLUME}`);

      await expect(
        page.getByRole("button", {
          name: "Sample Series 04 Volume 3 · 14 of 192, Jump to a book",
        }),
      ).toBeVisible();
    });
  },
);

function countLine(page: Page, title: string) {
  return page
    .getByRole("list", { name: "Series" })
    .getByRole("listitem")
    .filter({ hasText: title })
    .locator("p")
    .last();
}

let storedView: LibraryView = DEFAULT_LIBRARY_VIEW;

function designsAsking(content: string) {
  return {
    ...sampleLibraryOn("android", { content }),
    libraryView: () => storedView,
    setLibraryView: (view: LibraryView) => {
      storedView = view;
      return null;
    },
  };
}

for (const { group, content, goes, lines } of [
  {
    group: "the base",
    content: "designs",
    goes: "/",
    lines: [
      ["Sample Series 05", "One-shot"],
      ["Sample Series 01", "3 volumes"],
      ["Sample Series 03", "22 chapters"],
      ["Sample Series 07", "3 volumes"],
    ],
  },
  {
    group: "Series 04 in depth, in the chapters variant",
    content: "designs-chapters",
    goes: "/",
    lines: [["Sample Series 04", "8 volumes · 6 chapters"]],
  },
  {
    group: "other series, in the webtoon variant",
    content: "designs-webtoon",
    goes: "/",
    lines: [
      ["Sample Series 07", "142 chapters"],
      ["Sample Series 02", "5 volumes"],
    ],
  },
  {
    group: "counts, in the 128-series variant",
    content: "designs-128-series",
    goes: "/",
    lines: [["Sample Series 01", "3 volumes"]],
  },
] as const) {
  test.describe(
    `The count lines the designs draw for ${group}, on an Android phone`,
    { tag: "@native" },
    () => {
      test.use({ backend: designsAsking(content) });

      test.beforeEach(async ({ page, platform }) => {
        test.skip(platform !== "android", "the Android phone's screens");
        storedView = VIEW_WITH_COUNTS_UNDER_COVERS;
        await serveSampleArt(page);
      });

      test("draws each series' count under its cover", async ({ page }) => {
        await page.goto(goes);

        for (const [title, line] of lines) {
          await expect(countLine(page, title)).toHaveText(line);
        }
      });
    },
  );
}

test.describe(
  "The headers the designs draw with the state's named variants, on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      await serveSampleArt(page);
    });

    test.describe("the 128-series variant", () => {
      test.use({ backend: designsAsking("designs-128-series") });

      test("heads the Library with 128 series", async ({ page }) => {
        await page.goto("/");

        await expect(
          page.locator("main header [data-slot=series-count]"),
        ).toHaveText("128 series");
      });
    });

    test.describe("the tabs variant", () => {
      test.use({ backend: designsAsking("designs-tabs") });

      test("tells Series 04 as twelve volumes, six chapters and two specials", async ({
        page,
      }) => {
        await page.goto(`/series/${sampleSeriesId(4)}`);

        await expect(
          page.getByText("Manga · 12 volumes · 6 chapters · 2 specials"),
        ).toBeVisible();
      });
    });
  },
);
