import type { Page } from "@playwright/test";

import type { LibraryListing, Platform } from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import {
  backendMissingAShare,
  backendOn,
  expectNothingReal,
  MISSING_SHARE_FOLDER,
  openLibrary,
  openTheShareSheet,
  REAL_NAMES,
  REAL_TAGS,
  SCREENSHOT_MODE_SHORTCUT,
  turnOnScreenshotMode,
} from "./screenshot-mode-names.ts";
import { serveSampleArt, settleOnceAnswered } from "./screens.ts";

const NAMES_AND_TAGS = [...REAL_NAMES, ...REAL_TAGS, /\bLETTERS\b/u];
const FILTERED_TAGS = ["Letters", "Seinen"];
const CHAPTER_WORD = "Lighthouse";
const STAND_IN_TAG = /^Tag \d+$/;

type RelocateOutcome = "rescanned" | "unreachable";

const RESCANNED = {
  kind: "rescanned",
  added: 0,
  updated: 0,
  moved: 0,
  removed: 0,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
} as const;

function backendRelocatingTheShare(
  platform: Platform,
  outcome: RelocateOutcome,
): FakeBackend {
  return {
    ...backendMissingAShare(platform),
    relocateLibraryFolder: (id) => ({
      id,
      name: MISSING_SHARE_FOLDER.folder.name,
      outcome: outcome === "rescanned" ? RESCANNED : { kind: "unreachable" },
    }),
  };
}

const LISTING_BY_TAGS: LibraryListing = {
  ...NEW_LIBRARY_LISTING,
  filter: { ...NEW_LIBRARY_LISTING.filter, tags: FILTERED_TAGS },
};

function backendFilteringByTags(platform: Platform): FakeBackend {
  const backend = backendOn(platform);
  return {
    ...backend,
    libraryFilterChoices: async () => {
      const choices = await backend.libraryFilterChoices();
      return {
        ...choices,
        tags: choices.tags.map((tag) => (tag === "Letters" ? "LETTERS" : tag)),
        tagAliases: { Letters: "LETTERS" },
      };
    },
    libraryListing: () => LISTING_BY_TAGS,
    setLibraryListing: () => null,
  };
}

function backendMatchingNothing(platform: Platform): FakeBackend {
  const filtering = backendFilteringByTags(platform);
  return {
    ...filtering,
    librarySeries: (after, listing) =>
      listing.filter.tags.length > 0
        ? { series: [], next: null }
        : filtering.librarySeries(after, listing),
    librarySeriesCount: (filter) =>
      filter.tags.length > 0 ? 0 : filtering.librarySeriesCount(filter),
  };
}

async function chooseTheShareAgain(page: Page): Promise<void> {
  await openTheShareSheet(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await settleOnceAnswered(page);
}

async function openSortAndFilter(page: Page): Promise<void> {
  const opener = page
    .getByRole("main")
    .getByRole("button", { name: /^Sort and filter/ });
  test.skip(
    (await opener.count()) === 0,
    "this screen folds Sort and filter into its More menu",
  );
  await opener.first().click();
  const sheet = page
    .getByRole("dialog", { name: "Sort and filter" })
    .or(page.getByRole("complementary", { name: "Sort and filter" }));
  await expect(sheet).toBeVisible();
  const moreTags = sheet.getByRole("button", { name: /tags/i });
  if ((await moreTags.count()) > 0) {
    await moreTags.first().click();
  }
}

function walkOn(platform: Platform): void {
  test.beforeEach(async ({ page }) => {
    await serveSampleArt(page);
  });

  test.describe("turned on before the app opens", () => {
    test.beforeEach(async ({ page }) => {
      await turnOnScreenshotMode(page);
    });

    test.describe("with a share still out of reach", () => {
      test.use({ backend: backendRelocatingTheShare(platform, "unreachable") });

      test("the notice that it's still out of reach names no real folder or server", async ({
        page,
      }) => {
        await chooseTheShareAgain(page);

        await expectNothingReal(page, "the still-missing notice", REAL_NAMES);
      });
    });

    test.describe("with a share back in reach", () => {
      test.use({ backend: backendRelocatingTheShare(platform, "rescanned") });

      test("the notice that it's back names no real folder or share", async ({
        page,
      }) => {
        await chooseTheShareAgain(page);

        await expectNothingReal(page, "the share-back notice", REAL_NAMES);
      });
    });

    test.describe("with the library filtered by tags", () => {
      test.use({ backend: backendFilteringByTags(platform) });

      test("the filter's chips name no real tag", async ({ page }) => {
        await openLibrary(page);

        await expectNothingReal(page, "the filter chips", NAMES_AND_TAGS);
      });

      test("Sort and filter names its tags by their stand-ins", async ({
        page,
      }) => {
        await openLibrary(page);

        await openSortAndFilter(page);

        await expect(
          page.getByRole("button", { name: STAND_IN_TAG, pressed: true }),
        ).toHaveCount(FILTERED_TAGS.length);
        await expectNothingReal(page, "Sort and filter", NAMES_AND_TAGS);
      });
    });

    test.describe("with tags that match nothing", () => {
      test.use({ backend: backendMatchingNothing(platform) });

      test("the sentence saying nothing matches names no real tag", async ({
        page,
      }) => {
        await page.goto("/");

        await expect(
          page.getByText("No series match these filters").first(),
        ).toBeVisible();
        await expectNothingReal(page, "nothing matches", NAMES_AND_TAGS);
      });
    });

    test.describe("searching", () => {
      test.use({ backend: backendOn(platform) });

      test("the search names no real series or chapter", async ({ page }) => {
        await page.goto(`/search?q=${CHAPTER_WORD}`);
        if (platform === "android") {
          await expect(
            page.getByRole("heading", { name: /^Chapter titles/ }),
          ).toBeVisible();
        }
        await settleOnceAnswered(page);

        await expectNothingReal(page, "the search", REAL_NAMES);
      });
    });
  });
}

test.describe(
  "Screenshot mode's notices on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android phone's look");
    });

    walkOn("android");
  },
);

test.describe("Screenshot mode's notices", () => {
  walkOn("linux");
});

test.describe("with an existing desktop missing-folder notice", () => {
  test.use({ backend: backendMissingAShare("linux") });

  test("shows the missing folder under its stand-in after clearing old notices", async ({
    page,
  }) => {
    await page.goto("/");
    const notices = page.getByRole("region", { name: "Notifications F6" });
    await expect(
      notices.getByText(/can’t open Sample Share Folder/),
    ).toBeVisible();

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(notices.getByText(/can’t open Folder \d+/)).toBeVisible();
    await expect(notices.getByText(/Sample Share Folder/)).toHaveCount(0);
  });

  test("masks a missing folder's path when its unlink confirmation is open", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Unlink it" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Sample Share Folder");

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(dialog).toContainText(/Folder \d+/);
    await expectNothingReal(page, "the unlink confirmation", REAL_NAMES);
  });
});
