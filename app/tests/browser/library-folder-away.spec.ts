import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  leavePhoneForm,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  sidewaysOverflow,
  test as base,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

type WireMissing = Awaited<
  ReturnType<FakeBackend["missingLibraryFolders"]>
>[number];

declare global {
  interface Window {
    __saidEmpty?: boolean;
  }
}

const HIDDEN = 41;
const COMICS_GONE: WireMissing = {
  folder: {
    id: "5a4d1e00-0000-4000-8002-000000000002",
    kind: "linked",
    name: "Comics",
    location: "/media/Comics",
    isAvailable: false,
  },
  problem: { kind: "missing" },
  hiddenSeries: HIDDEN,
  isShownAnyway: false,
};
const READABLE = sampleSeries(3);

const state = {
  listed: [] as typeof READABLE,
  missing: [] as WireMissing[],
  hidden: 0,
};
const folderReads: HeldReads = { isHolding: false, waiting: [] };
const seriesReads: HeldReads = { isHolding: false, waiting: [] };

const test = base.extend<{ wideOn: Platform | undefined }>({
  wideOn: [undefined, { option: true }],
  backend: async ({ platform, wideOn }, use) => {
    const listSeries = pagedSeries(() => state.listed);
    await use({
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo(platform ?? wideOn ?? "linux"),
      librarySeries: async (...asked) => {
        await answerOnceReleased(seriesReads);
        return listSeries(...asked);
      },
      librarySeriesCount: () => state.listed.length,
      missingLibraryFolders: async () => {
        await answerOnceReleased(folderReads);
        return [...state.missing];
      },
      libraryHiddenSeriesCount: () => state.hidden,
    });
  },
});

function card(page: Page): Locator {
  return page.getByRole("status").filter({ hasText: "Comics isn’t there" });
}

function emptyWords(page: Page): Locator {
  return page.getByText(english.library_empty, { exact: true });
}

function addFolder(page: Page): Locator {
  return page.getByRole("main").getByRole("button", { name: "Add a folder" });
}

async function watchForEmptyWords(page: Page): Promise<void> {
  await page.addInitScript((words) => {
    new MutationObserver(() => {
      if (document.body.textContent.includes(words)) {
        window.__saidEmpty = true;
      }
    }).observe(document, { childList: true, subtree: true });
  }, english.library_empty);
}

function saidEmpty(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__saidEmpty === true);
}

test.describe(
  "the Library with a folder away, on a phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform === undefined, "only phones show the card in place");
      state.listed = [];
      state.missing = [COMICS_GONE];
      state.hidden = HIDDEN;
      folderReads.isHolding = false;
      seriesReads.isHolding = false;
    });

    test.afterEach(() => {
      releaseEvery(folderReads);
      releaseEvery(seriesReads);
    });

    test("shows the card alone when every series is in that folder", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(card(page)).toBeVisible();
      await expect(emptyWords(page)).toHaveCount(0);
      await expect(addFolder(page)).toHaveCount(0);
    });

    test("shows the card alone when nothing was ever read either", async ({
      page,
    }) => {
      state.missing = [{ ...COMICS_GONE, hiddenSeries: 0 }];
      state.hidden = 0;
      await page.goto("/");

      await expect(card(page)).toBeVisible();
      await expect(emptyWords(page)).toHaveCount(0);
      await expect(addFolder(page)).toHaveCount(0);
    });

    test("shows the card alone on an Android tablet held upright", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "Android's tablets take this form");
      await page.setViewportSize({ width: 800, height: 1280 });
      await page.goto("/");

      await expect(card(page)).toBeVisible();
      await expect(emptyWords(page)).toHaveCount(0);
      await expect(addFolder(page)).toHaveCount(0);
    });

    test("lists the series of the other folders under the card", async ({
      page,
    }) => {
      state.listed = READABLE;
      await page.goto("/");

      await expect(card(page)).toBeVisible();
      await expect(
        page.getByRole("list", { name: "Series" }).getByRole("listitem"),
      ).toHaveCount(READABLE.length);
      await expect(emptyWords(page)).toHaveCount(0);
    });

    test("never calls the library empty before it knows of the folder", async ({
      page,
    }) => {
      await watchForEmptyWords(page);
      folderReads.isHolding = true;
      await page.goto("/");
      await expect(page.locator("[data-slot=skeleton]").first()).toBeVisible();
      await expect(emptyWords(page)).toHaveCount(0);

      releaseEvery(folderReads);

      await expect(card(page)).toBeVisible();
      expect(await saidEmpty(page)).toBe(false);
    });

    test("never calls the library empty while a folder goes, or while it comes back", async ({
      page,
    }) => {
      state.listed = READABLE;
      state.missing = [];
      state.hidden = 0;
      await watchForEmptyWords(page);
      await page.goto("/");
      const tiles = page
        .getByRole("list", { name: "Series" })
        .getByRole("listitem");
      await expect(tiles).toHaveCount(READABLE.length);

      state.listed = [];
      state.missing = [COMICS_GONE];
      state.hidden = HIDDEN;
      folderReads.isHolding = true;
      await emitFakeEvent(page, "library-changed", null);
      await expect(tiles).toHaveCount(0);
      releaseEvery(folderReads);
      await expect(card(page)).toBeVisible();

      state.listed = READABLE;
      state.missing = [];
      state.hidden = 0;
      seriesReads.isHolding = true;
      await emitFakeEvent(page, "library-changed", null);
      await expect(card(page)).toHaveCount(0);
      releaseEvery(seriesReads);
      await expect(tiles).toHaveCount(READABLE.length);

      expect(await saidEmpty(page)).toBe(false);
    });

    test("says the library is empty once the folder is back with nothing in it", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(card(page)).toBeVisible();

      state.missing = [];
      state.hidden = 0;
      await emitFakeEvent(page, "library-changed", null);

      await expect(card(page)).toHaveCount(0);
      await expect(emptyWords(page)).toBeVisible();
      await expect(addFolder(page)).toBeVisible();
    });

    test("counts the hidden series instead of calling the library empty once the card is dismissed", async ({
      page,
    }) => {
      await page.goto("/");

      await card(page).getByRole("button", { name: "Dismiss" }).click();

      await expect(card(page)).toHaveCount(0);
      await expect(page.locator("main [data-slot=series-count]")).toHaveText(
        "No series · 41 hidden",
      );
      await expect(emptyWords(page)).toHaveCount(0);
      await expect(
        page.getByRole("heading", { level: 1, name: "Library" }),
      ).toBeFocused();
    });

    test("fits the card alone on a 320px wide phone at 200% text", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto("/");

      await expect(card(page)).toBeVisible();
      await expect(emptyWords(page)).toHaveCount(0);
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  },
);

const WIDE = [
  "android",
  "ios",
  "linux",
  "macos",
  "windows",
] as const satisfies readonly Platform[];

for (const wideOn of WIDE) {
  test.describe(`the Library with a folder away, on a wide ${wideOn} screen`, () => {
    testOnlyInItsWebview(wideOn);
    test.use({ wideOn });

    test.beforeEach(({ page, platform }) => {
      test.skip(
        platform !== undefined || viewportOf(page).width < MEDIUM_MIN_WIDTH,
        "phones show the card in place",
      );
      state.listed = [];
      state.missing = [COMICS_GONE];
      state.hidden = HIDDEN;
      folderReads.isHolding = false;
      seriesReads.isHolding = false;
    });

    test.beforeEach(({ page }) => leavePhoneForm(page, wideOn));

    test.afterEach(() => {
      releaseEvery(folderReads);
      releaseEvery(seriesReads);
    });

    function notice(page: Page): Locator {
      return page
        .getByRole(wideOn === "windows" ? "region" : "listitem")
        .filter({ hasText: "Comics isn’t there" });
    }

    test("counts the hidden series beside the notice, and once it is dismissed", async ({
      page,
    }) => {
      const count = page.locator("[data-slot=series-count]");
      await page.goto("/");

      await expect(notice(page)).toBeVisible();
      await expect(count).toHaveText("No series · 41 hidden");
      await expect(
        page.getByRole("heading", { level: 1, name: "Library" }),
      ).toBeVisible();
      await expect(emptyWords(page)).toHaveCount(0);
      await expect(addFolder(page)).toHaveCount(0);

      await notice(page).getByRole("button", { name: "Dismiss" }).click();

      await expect(notice(page)).toHaveCount(0);
      await expect(count).toHaveText("No series · 41 hidden");
      await expect(emptyWords(page)).toHaveCount(0);
    });

    test("calls a library nothing was ever read in empty only once the notice is dismissed", async ({
      page,
    }) => {
      state.missing = [{ ...COMICS_GONE, hiddenSeries: 0 }];
      state.hidden = 0;
      await page.goto("/");
      await expect(notice(page)).toBeVisible();
      await expect(emptyWords(page)).toHaveCount(0);

      await notice(page).getByRole("button", { name: "Dismiss" }).click();

      await expect(emptyWords(page)).toBeVisible();
      await expect(addFolder(page)).toBeVisible();
    });

    test("never calls the library empty before it knows of the folder", async ({
      page,
    }) => {
      await watchForEmptyWords(page);
      folderReads.isHolding = true;
      await page.goto("/");
      await expect(page.locator("[data-slot=skeleton]").first()).toBeVisible();

      releaseEvery(folderReads);

      await expect(notice(page)).toBeVisible();
      expect(await saidEmpty(page)).toBe(false);
    });

    test("never calls the library empty while a folder goes, or while it comes back", async ({
      page,
    }) => {
      state.listed = READABLE;
      state.missing = [];
      state.hidden = 0;
      await watchForEmptyWords(page);
      await page.goto("/");
      const tiles = page
        .getByRole("list", { name: "Series" })
        .getByRole("listitem");
      await expect(tiles).toHaveCount(READABLE.length);

      state.listed = [];
      state.missing = [COMICS_GONE];
      state.hidden = HIDDEN;
      folderReads.isHolding = true;
      await emitFakeEvent(page, "library-changed", null);
      await expect(tiles).toHaveCount(0);
      releaseEvery(folderReads);
      await expect(notice(page)).toBeVisible();

      state.listed = READABLE;
      state.missing = [];
      state.hidden = 0;
      seriesReads.isHolding = true;
      await emitFakeEvent(page, "library-changed", null);
      await expect(notice(page)).toHaveCount(0);
      releaseEvery(seriesReads);
      await expect(tiles).toHaveCount(READABLE.length);

      expect(await saidEmpty(page)).toBe(false);
    });

    test("says the library is empty once the folder is back with nothing in it", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(notice(page)).toBeVisible();

      state.missing = [];
      state.hidden = 0;
      await emitFakeEvent(page, "library-changed", null);

      await expect(notice(page)).toHaveCount(0);
      await expect(emptyWords(page)).toBeVisible();
      await expect(addFolder(page)).toBeVisible();
    });
  });
}
