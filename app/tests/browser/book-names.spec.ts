import type { Page } from "@playwright/test";

import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { CommandFailure } from "./fake-backend.ts";
import { accessibilityViolations, expect, test } from "./fixtures.ts";
import { pressControl } from "./reader-book.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import {
  expectNothingReal,
  turnOnScreenshotMode,
} from "./screenshot-mode-names.ts";

const FILE_NAMED = 22;
const SERIES_TITLE = "Sample Series 22";
const FILE_NAME = /Sample Series 22 (?:v|c|SP)\d/u;
const VOLUME_TITLE = "Volume 3 · Letters from Across the Northern Sea";
const CHAPTER_TITLE = "Chapter 13 · The Second Letter";
const SPECIAL_NAME = "Sample Series 22 SP01";
const VOLUME_3 = sampleBookId(FILE_NAMED, 3);
const CHAPTER_12 = sampleBookId(FILE_NAMED, 4);
const SERIES_PATH = `/series/${sampleSeriesId(FILE_NAMED)}`;
const TABLET = { width: 900, height: 1200 };
const HIDDEN_NAMES = [
  /Sample Series \d+/,
  /Letters from Across the Northern Sea/,
  /The Second Letter/,
];
const OWN_NUMBER = /(?:Volume|Chapter) \d/;

const library = freshSampleLibraryOn("android", {
  content: "designs-file-named",
});

test.use({ backend: library.backend });

async function wordsOn(page: Page): Promise<string> {
  const body = page.locator("body");
  return [await body.ariaSnapshot(), await body.innerText()].join("\n");
}

async function expectNoFileName(page: Page): Promise<void> {
  const words = (await wordsOn(page)).replaceAll(SPECIAL_NAME, "");
  expect(words).not.toMatch(FILE_NAME);
}

async function openChapters(page: Page): Promise<void> {
  await page.goto(SERIES_PATH);
  await page.getByRole("tab", { name: /^Chapters/u }).click();
  await expect(
    page.getByRole("button", { name: "More for Chapter 13" }),
  ).toBeVisible();
}

async function removeBookmarkOfChapter13(page: Page): Promise<void> {
  const more = page.getByRole("button", { name: "More for Chapter 13" });
  const sheet = page.getByRole("dialog", { name: "Chapter 13" });
  await more.click();
  await expect(
    sheet.getByRole("heading", { name: "Chapter 13", exact: true }),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Bookmark" }).click();
  await expect(sheet).toBeHidden();

  await more.click();
  await sheet.getByRole("button", { name: "Remove bookmark" }).click();
  await expect(
    page.getByRole("region", { name: /^Notifications/u }),
  ).toContainText("Bookmark removed from Chapter 13");
}

test.describe(
  "books whose files are named by their release, on Android",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android screens");
      library.startAfresh();
      await serveSampleArt(page);
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
      });
    });

    test("names a book in History by its number, to the eye and to a screen reader", async ({
      page,
    }) => {
      await page.goto("/history");
      const row = page.getByRole("listitem").filter({ hasText: SERIES_TITLE });

      await expect(row).toContainText("Volume 3 · page 14 of 192");
      await expect(row.getByRole("link")).toHaveAccessibleName(
        new RegExp(`^Continue ${SERIES_TITLE}, Volume 3 · page 14 of 192`, "u"),
      );
      await row
        .getByRole("button", { name: `More for ${SERIES_TITLE}, Volume 3` })
        .click();
      await expect(
        page.getByRole("menuitem", { name: "Continue reading" }),
      ).toBeVisible();
      await expectNoFileName(page);
      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("names the books of a series by number, with their own titles in its list", async ({
      page,
    }) => {
      await openChapters(page);
      const list = page.getByRole("list", { name: "Books" });

      await expect(
        page.getByRole("region", { name: "Continue" }),
      ).toContainText("Volume 3, page 14 of 192");
      await expect(list.getByRole("link")).toHaveText([
        /^\s*Chapter 12\b(?! ·)/u,
        new RegExp(`^\\s*${CHAPTER_TITLE}`, "u"),
      ]);
      await expect(
        list.getByRole("link", { name: new RegExp(`^${CHAPTER_TITLE}`, "u") }),
      ).toBeVisible();
      await expectNoFileName(page);

      await page.getByRole("tab", { name: /^Specials/u }).click();
      await expect(
        page.getByRole("link", { name: new RegExp(`^${SPECIAL_NAME}`, "u") }),
      ).toBeVisible();
    });

    test("names a book in its sheet and in the notice of its bookmark by its number", async ({
      page,
    }) => {
      await openChapters(page);
      await removeBookmarkOfChapter13(page);
      await expectNoFileName(page);
    });

    test("finds a book in a series by its number, its own title and its file's name", async ({
      page,
    }) => {
      await openChapters(page);
      const links = page.getByRole("list", { name: "Books" }).getByRole("link");
      await page.getByRole("button", { name: "Find a book" }).click();
      const field = page.getByRole("searchbox", { name: "Find a book" });

      for (const words of ["chapter 13", "second letter", "22 c013"]) {
        await field.fill(words);
        await expect(links).toHaveCount(1);
        await expect(links).toHaveText(
          new RegExp(`^\\s*${CHAPTER_TITLE}`, "u"),
        );
      }
    });

    test("lists books in the reader's Jump to a book by number and title", async ({
      page,
    }) => {
      await page.goto(`/read/${VOLUME_3}`);
      await pressControl(
        page.getByRole("button", { name: /, Jump to a book$/u }),
      );
      const list = page.getByRole("dialog", { name: "Jump to a book" });

      await expect(list.getByRole("link")).toHaveText([
        /^\s*Volume 1\b(?! ·)/u,
        /^\s*Volume 2\b(?! ·)/u,
        new RegExp(`^\\s*${VOLUME_TITLE}`, "u"),
        /^\s*Chapter 12\b(?! ·)/u,
        new RegExp(`^\\s*${CHAPTER_TITLE}`, "u"),
        new RegExp(`^\\s*${SPECIAL_NAME}`, "u"),
      ]);
      await expectNoFileName(page);
    });

    test("names the open book, the books either side and what comes next by number in the reader", async ({
      page,
    }) => {
      await page.goto(`/read/${CHAPTER_12}`);
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: "Chapter 12",
          exact: true,
        }),
      ).toBeAttached();
      await expect(
        page.getByRole("button", {
          name: new RegExp(
            `^${SERIES_TITLE} Chapter 12 · (Page )?1 of 24, Jump to a book$`,
            "u",
          ),
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Previous chapter: Volume 3" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Next chapter: Chapter 13" }),
      ).toBeVisible();
      await expectNoFileName(page);

      await page.keyboard.press("End");
      await expect(
        page.getByRole("img", { name: "Page 24", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("ArrowRight");
      await expect(
        page.getByRole("heading", { level: 2, name: "Chapter 12 finished" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Read Chapter 13", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(CHAPTER_TITLE, { exact: true }),
      ).toBeVisible();
      await expectNoFileName(page);
      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("resumes a book in quick open by its number", async ({ page }) => {
      await page.goto("/");
      await expect(
        page
          .getByRole("list", { name: "Series" })
          .getByRole("listitem")
          .first(),
      ).toBeVisible();
      await page.keyboard.press("Control+k");
      const panel = page.getByRole("dialog", { name: "Quick open" });

      await expect(
        panel.getByRole("option").filter({ hasText: "Volume 3, page 14" }),
      ).not.toHaveCount(0);
      await expectNoFileName(page);
    });

    test("keeps one name from the Library to the reader, a notice and History", async ({
      page,
    }) => {
      await page.goto("/");
      await page
        .getByRole("link", { name: new RegExp(`^${SERIES_TITLE}`, "u") })
        .first()
        .click();
      await page
        .getByRole("link", { name: "Continue Volume 3 at page 14" })
        .click();
      await expect(
        page.getByRole("heading", { level: 1, name: "Volume 3", exact: true }),
      ).toBeAttached();
      await expectNoFileName(page);

      await pressControl(
        page.getByRole("link", { name: `Back to ${SERIES_TITLE}` }),
      );
      await expect(
        page.getByRole("heading", { level: 1, name: SERIES_TITLE }),
      ).toBeVisible();
      await expectNoFileName(page);

      await page.getByRole("tab", { name: /^Chapters/u }).click();
      await removeBookmarkOfChapter13(page);
      await expectNoFileName(page);

      await page.goto("/history");
      await expect(
        page.getByRole("link", {
          name: new RegExp(
            `^Continue ${SERIES_TITLE}, Volume 3 · page 14`,
            "u",
          ),
        }),
      ).toBeVisible();
      await expectNoFileName(page);
    });

    test("shows no file name, title or number in Screenshot mode on the same path", async ({
      page,
    }) => {
      await turnOnScreenshotMode(page);

      for (const [path, names] of [
        ["/", [...HIDDEN_NAMES, OWN_NUMBER]],
        ["/history", [...HIDDEN_NAMES, OWN_NUMBER]],
        [SERIES_PATH, HIDDEN_NAMES],
        [`/read/${VOLUME_3}`, [...HIDDEN_NAMES, OWN_NUMBER]],
      ] as const) {
        await page.goto(path);
        await expect(page.getByText(/Series \d{2}/u).first()).toBeAttached();
        await expectNothingReal(page, path, names);
      }
      await pressControl(
        page.getByRole("button", { name: /, Jump to a book$/u }),
      );
      await expect(
        page
          .getByRole("dialog", { name: "Jump to a book" })
          .getByRole("link", { name: /^Book 3\b/u }),
      ).toBeVisible();
      await expectNothingReal(page, "Jump to a book", [
        ...HIDDEN_NAMES,
        OWN_NUMBER,
      ]);
    });

    test("names books the same way on a tablet", async ({ page }) => {
      await page.setViewportSize(TABLET);
      await openChapters(page);

      await expect(
        page.getByText(CHAPTER_TITLE, { exact: true }).first(),
      ).toBeVisible();
      await expectNoFileName(page);

      await page.goto("/history");
      await expect(
        page.getByRole("listitem").filter({ hasText: SERIES_TITLE }),
      ).toContainText("Volume 3 · page 14 of 192");
      await expectNoFileName(page);
    });
  },
);

test.describe(
  "a book named by its release that doesn't open, on Android",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android screens");
      library.startAfresh();
    });

    test.describe("a damaged one", () => {
      test.use({
        backend: {
          ...library.backend,
          openBook: async (...asked) => ({
            ...(await library.backend.openBook(...asked)),
            damage: { promisedPages: 200, cause: "archiveEndsEarly" },
          }),
        },
      });

      test("says which volume is damaged by its number", async ({ page }) => {
        await page.goto(`/read/${VOLUME_3}`);

        await expect(
          page.getByRole("heading", { name: "Part of Volume 3 is damaged" }),
        ).toBeVisible();
        await expectNoFileName(page);
      });
    });

    test.describe("one that can't be read", () => {
      test.use({
        backend: {
          ...library.backend,
          openBook: () => {
            throw new CommandFailure({
              code: "bookUnreadable",
              message: "the book didn't open",
            });
          },
        },
      });

      test("names the volume by its number beside its series on a tablet", async ({
        page,
      }) => {
        await page.setViewportSize(TABLET);
        await page.goto(`/read/${VOLUME_3}`);

        await expect(page.getByText("Volume 3", { exact: true })).toBeVisible();
        await expectNoFileName(page);
      });
    });
  },
);
