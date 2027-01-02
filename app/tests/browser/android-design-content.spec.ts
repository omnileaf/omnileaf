import type { Page } from "@playwright/test";

import {
  DEFAULT_LIBRARY_VIEW,
  type LibraryView,
} from "../../src/lib/ipc/bindings.ts";
import { expect, settle, test } from "./fixtures.ts";
import { pressControl } from "./reader-book.ts";
import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { VIEW_WITH_COUNTS_UNDER_COVERS } from "./view-options.ts";

const DESIGN_CONTENT = { content: "designs" };
const realNow = Date.now.bind(Date);

/** The sample backend lives in the test's process, so its clock is Node's and the page's has to be held beside it. */
async function holdBothClocksAt(page: Page, at: Date): Promise<void> {
  const started = realNow();
  Date.now = () => at.getTime() + realNow() - started;
  await page.clock.setFixedTime(at);
}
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
          name: /^Sample Series 04 Volume 3 · (Page )?14 of 192, Jump to a book$/u,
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

test.describe(
  "The History the designs draw, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: sampleLibraryOn("android", { ...DESIGN_CONTENT, clock: "24h" }),
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      await serveSampleArt(page);
      await holdBothClocksAt(page, new Date(2026, 11, 9, 23, 30));
    });

    test.afterEach(() => {
      Date.now = realNow;
    });

    test("times today's two reads 21:40 and 08:12 and yesterday's 22:05 and 19:30", async ({
      page,
    }) => {
      await page.goto("/history");

      const rows = page.getByRole("listitem");

      await expect(rows.nth(0)).toContainText("Sample Series 04");
      await expect(rows.nth(0)).toContainText("21:40");
      await expect(rows.nth(1)).toContainText("Sample Series 07");
      await expect(rows.nth(1)).toContainText("08:12");
      await expect(rows.nth(2)).toContainText("Sample Series 01");
      await expect(rows.nth(2)).toContainText("22:05");
      await expect(rows.nth(3)).toContainText("Sample Series 06");
      await expect(rows.nth(3)).toContainText("19:30");
    });
  },
);

test.describe(
  "The long series the designs draw in the 200-chapters variant, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: sampleLibraryOn("android", { content: "designs-200-chapters" }),
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      await serveSampleArt(page);
    });

    test("titles the chapters around the current one in the Jump list", async ({
      page,
    }) => {
      await page.goto(`/read/${sampleBookId(11, 147)}`);
      await pressControl(page.getByRole("button", { name: /Jump to a book/ }));

      const jump = page.getByRole("dialog", { name: "Jump to a book" });

      await expect(jump).toContainText("Chapter 144 · The Night Ferry");
      await expect(jump).toContainText(
        "Chapter 148 · The Harbour Gate at Night",
      );
      await expect(jump).toContainText("Chapter 154 · The Second Letter");
    });
  },
);

test.describe(
  "The not-connected series the designs draw in the not-connected variant, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: sampleLibraryOn("android", {
        content: "designs-not-connected",
        missing: "folder",
      }),
    });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      await serveSampleArt(page);
    });

    test("marks Series 04 not connected, with its Continue card kept", async ({
      page,
    }) => {
      await page.goto(`/series/${sampleSeriesId(4)}`);

      await expect(
        page.getByRole("region", { name: "About" }).getByText("Not connected"),
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Continue" }),
      ).toContainText("Volume 3, page 14 of 192");
    });

    test("leaves Series 07 connected", async ({ page }) => {
      await page.goto(`/series/${sampleSeriesId(7)}`);

      await expect(
        page.getByRole("region", { name: "About" }).getByText("Not connected"),
      ).toHaveCount(0);
    });
  },
);

test.describe(
  "The filter sheet the designs draw in the 128-series variant, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: designsAsking("designs-128-series") });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      storedView = DEFAULT_LIBRARY_VIEW;
      await serveSampleArt(page);
    });

    test("offers Slice of life, Seinen and Sea first, and shows 24 unread Japanese series", async ({
      page,
    }) => {
      await page.goto("/");
      await page.getByRole("button", { name: /^Sort and filter/ }).click();
      const sheet = page.getByRole("dialog", { name: "Sort and filter" });
      await settle(sheet);
      await sheet.getByRole("radio", { name: "Unread" }).click();
      await sheet.getByRole("button", { name: "Japanese" }).click();

      const tags = sheet.getByRole("group", { name: "Tags" });

      await expect(tags.getByRole("button")).toHaveText([
        "Slice of life",
        "Seinen",
        "Sea",
        "More tags",
      ]);
      await expect(
        sheet.getByRole("button", { name: "Show 24 series" }),
      ).toBeVisible();
    });
  },
);

test.describe(
  "The long-titled series the designs draw in the Library, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: designsAsking("designs-long-title-library") });

    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      storedView = VIEW_WITH_COUNTS_UNDER_COVERS;
      await serveSampleArt(page);
    });

    test("is the fourth tile, with three books and one unread", async ({
      page,
    }) => {
      await page.goto("/");

      const tile = page
        .getByRole("list", { name: "Series" })
        .getByRole("listitem")
        .nth(3);

      await expect(tile).toContainText("The Lighthouse Keeper’s Apprentice");
      await expect(tile.getByRole("link")).toHaveAccessibleName(
        /3 volumes, 1 unread/,
      );
    });
  },
);
