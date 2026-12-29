import type { Locator, Page } from "@playwright/test";

import { brokenWords } from "./broken-words.ts";
import {
  boxesOverlap,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { openLibraryMore, openSortAndFilter } from "./library-controls.ts";
import {
  BOOK_ID,
  readerBackend,
  servePages,
  tapForTheControls,
  waitForTheBook,
} from "./reader-book.ts";
import { type Screen, sampleLibraryOn, SCREENS, visit } from "./screens.ts";
import { drawInTheStandIn } from "./stand-in-font.ts";

const ROW_TITLE = {
  size: "17px",
  weight: "400",
  line: "22px",
  tracking: "-0.43px",
};
const ROW_SECOND_LINE = {
  size: "15px",
  weight: "400",
  line: "20px",
  tracking: "-0.23px",
};
const NARROW_PHONE = { width: 320, height: 640 };
const SEGMENTS = 32;
const NAMES_IN_FULL = [
  { name: "licences", words: ["@tauri-apps/api", "@floating-ui/core"] },
  { name: "tag settings", words: ["Slice of life", "Letters"] },
  {
    name: "library tab settings",
    words: ["New chapters", "Built in · hidden", "Plan to read"],
  },
  {
    name: "library settings with two folders counting",
    words: ["Sample Comics", "Sample Weekly", "Counting… 38 so far"],
  },
] as const;
/** Package names, which hold no space to break at. */
const MAY_BREAK: readonly string[] = ["licences"];

function screenNamed(name: string): Screen {
  const found = SCREENS.find((screen) => screen.name === name);
  if (found === undefined) {
    throw new Error(`no screen is called ${name}`);
  }
  return found;
}

function typeOf(words: Locator): Promise<typeof ROW_TITLE> {
  return words.evaluate((element) => {
    const drawn = getComputedStyle(element);
    return {
      size: drawn.fontSize,
      weight: drawn.fontWeight,
      line: drawn.lineHeight,
      tracking: drawn.letterSpacing,
    };
  });
}

async function expectType(
  within: Locator,
  type: typeof ROW_TITLE,
  texts: readonly string[],
): Promise<void> {
  for (const text of texts) {
    const words = within
      .getByText(text, { exact: true })
      .filter({ visible: true })
      .first();
    await expect(words).toBeVisible();
    expect(await typeOf(words), text).toEqual(type);
  }
}

function isCut(words: Locator): Promise<boolean> {
  return words.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const ink = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return ink.right > box.right + 1 || ink.right > window.innerWidth;
  });
}

function sortAndFilter(page: Page): Locator {
  return page.getByRole("dialog", { name: "Sort and filter" });
}

async function openReadingSettings(page: Page): Promise<Locator> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await waitForTheBook(page);
  await tapForTheControls(page);
  await page.getByRole("button", { name: "Reading settings" }).click();
  const sheet = page.getByRole("dialog", { name: "Reading settings" });
  await settle(sheet);
  return sheet;
}

test.describe("the text of an iPhone's rows", { tag: "@native" }, () => {
  test.use({ backend: sampleLibraryOn("ios") });
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "the iPhone's list text");
  });

  test("draws the Settings index in the row type", async ({ page }) => {
    await page.goto("/settings");

    await expectType(page.getByRole("main"), ROW_TITLE, [
      "General",
      "Appearance",
      "Follows the system",
    ]);
  });

  test("draws a settings page's titles and second lines in the row type", async ({
    page,
  }) => {
    await page.goto("/settings/library/adult-content");
    const main = page.getByRole("main");

    await expectType(main, ROW_TITLE, ["Show", "Blur covers", "Hide"]);
    await expectType(main, ROW_SECOND_LINE, ["Treat it like everything else."]);
  });

  test("draws the sort and filter sheet's rows in the row type", async ({
    page,
  }) => {
    await page.goto("/");
    await openSortAndFilter(page);
    const sheet = sortAndFilter(page);

    await expectType(sheet, ROW_TITLE, [
      "Sort by",
      "Recently added",
      "Read state",
      "Format",
      "Bookmarked",
      "Forgotten",
    ]);
    await expectType(sheet, ROW_SECOND_LINE, [
      "Series with a bookmarked page.",
      "Not opened in 3 months.",
    ]);
  });

  test("sets the choices of 18+ and Bookmarked as full-width capsules under their words", async ({
    page,
  }) => {
    await page.goto("/");
    await openSortAndFilter(page);
    await settle(sortAndFilter(page));

    for (const name of ["18+", "Bookmarked"]) {
      const choice = sortAndFilter(page).getByRole("radiogroup", { name });
      const row = sortAndFilter(page)
        .locator("[data-slot=setting-row]")
        .filter({ has: page.getByRole("radiogroup", { name }) });
      const words = await boxOf(row.locator("p").last());
      const capsule = await boxOf(choice);

      expect(capsule.y).toBeGreaterThanOrEqual(words.y + words.height);
      expect(capsule.width).toBe((await boxOf(row)).width);
      expect(capsule.height).toBe(SEGMENTS);
      expect(
        await choice.evaluate((element) =>
          Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
        ),
      ).toBeGreaterThanOrEqual(SEGMENTS / 2);
    }
  });

  test("draws the library's menu in the row type", async ({ page }) => {
    await page.goto("/");
    await openLibraryMore(page);

    await expectType(page.getByRole("menu"), ROW_TITLE, [
      "Sort and filter",
      "Manage tags",
    ]);
  });

  test("grows a row's text with the phone's text size", async ({ page }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.goto("/settings/library/adult-content");
    const main = page.getByRole("main");

    await expectType(main, { ...ROW_TITLE, size: "34px", line: "44px" }, [
      "Blur covers",
    ]);
    await expectType(main, { ...ROW_SECOND_LINE, size: "30px", line: "40px" }, [
      "Treat it like everything else.",
    ]);
  });

  test.describe("at the largest size on a narrow phone", () => {
    test.use({ viewport: NARROW_PHONE });
    test.beforeEach(async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
    });

    for (const { name, words } of NAMES_IN_FULL) {
      test.describe(name, () => {
        const screen = screenNamed(name);
        test.use({ backend: screen.backend("ios") });

        test("says each name in full", async ({ page }) => {
          await visit(page, screen, "ios");
          await drawInTheStandIn(page);

          for (const text of words) {
            const said = page
              .getByText(text, { exact: true })
              .filter({ visible: true })
              .first();
            await expect.poll(() => isCut(said), text).toBe(false);
            if (!MAY_BREAK.includes(name)) {
              await expect.poll(() => brokenWords(said)).toEqual([]);
            }
          }
        });
      });
    }

    test("puts a filter's choice under its words", async ({ page }) => {
      await page.goto("/");
      await openSortAndFilter(page);
      await drawInTheStandIn(page);
      const row = sortAndFilter(page)
        .locator("[data-slot=setting-row]")
        .filter({ hasText: "Series with a bookmarked page." });

      await settle(sortAndFilter(page));
      await expect.poll(() => brokenWords(row)).toEqual([]);
      const room = await row.evaluate((element) => {
        const words = element.querySelector("p:last-of-type");
        const choice = element.querySelector("[role=radio]");
        return words === null || choice === null
          ? undefined
          : choice.getBoundingClientRect().top -
              words.getBoundingClientRect().bottom;
      });
      expect(room).toBeGreaterThan(0);
    });

    test.describe("in the reader", () => {
      test.use({
        backend: readerBackend({
          ...DEFAULT_BACKEND,
          appInfo: () => fakeAppInfo("ios"),
        }),
      });

      test("keeps the reading settings' title clear of Done", async ({
        page,
      }) => {
        const sheet = await openReadingSettings(page);
        await drawInTheStandIn(page);
        const title = sheet.getByRole("heading", { name: "Reading settings" });

        await expect.poll(() => brokenWords(title)).toEqual([]);
        expect(
          boxesOverlap(
            await boxOf(title),
            await boxOf(sheet.getByRole("button", { name: "Done" })),
          ),
        ).toBe(false);
      });
    });
  });
});
