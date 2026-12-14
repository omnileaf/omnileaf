import type { Page } from "@playwright/test";

import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import { expect, test as base } from "./fixtures.ts";
import { openSortAndFilter } from "./library-controls.ts";
import { sampleLibraryOn } from "./screens.ts";

type WireMissing = Awaited<
  ReturnType<FakeBackend["missingLibraryFolders"]>
>[number];

const OLD_COMICS: WireMissing = {
  folder: {
    id: "5a4d1e00-0000-4000-8002-000000000009",
    kind: "linked",
    name: "Old comics",
    location: "Internal storage › Old comics",
    isAvailable: false,
  },
  problem: { kind: "looksEmpty" },
  hiddenSeries: 1,
  isShownAnyway: false,
};
const SHOW = /^(Show the folder|Show in folder), Old comics$/u;
const WORDS =
  /^(Its series are hidden until its books are back\. It may have moved, or its drive isn’t connected\.|Its books stay in your library in case its drive isn’t connected\. If you emptied it, remove them\.)$/u;

const state = {
  isEmpty: true,
  isShownAnyway: false,
  shown: [] as string[],
  found: [] as string[],
};

const test = base.extend({
  backend: async ({ platform }, use) => {
    const sample = sampleLibraryOn(platform ?? "linux");
    await use({
      ...sample,
      missingLibraryFolders: () =>
        state.isEmpty
          ? [{ ...OLD_COMICS, isShownAnyway: state.isShownAnyway }]
          : [],
      libraryHiddenSeriesCount: () =>
        state.isEmpty && !state.isShownAnyway ? 1 : 0,
      showMissingLibraryFolder: (_id, isShown) => {
        state.isShownAnyway = isShown;
        return null;
      },
      relocateLibraryFolder: (id) => {
        state.found.push(id);
        return null;
      },
      showLibraryFolderInFileManager: (id) => {
        state.shown.push(id);
        return null;
      },
    });
  },
});

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByText("Old comics looks empty").first()).toBeVisible();
}

async function bringBooksBack(page: Page): Promise<void> {
  state.isEmpty = false;
  await emitFakeEvent(page, "library-changed", null);
  await expect(page.getByText("Old comics looks empty")).toHaveCount(0);
}

async function recoverWithFocusInCard(page: Page): Promise<void> {
  await openLibrary(page);
  const find = page.getByRole("button", { name: "Find the folder" });
  await find.focus();
  await expect(find).toBeFocused();

  await bringBooksBack(page);

  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeFocused();
}

async function showAndHideSeries(page: Page): Promise<void> {
  await openLibrary(page);
  const show = page.getByRole("button", { name: "Show them anyway" });
  const hide = page.getByRole("button", { name: "Hide them again" });
  const count = page.locator("main [data-slot=series-count]");
  await show.click();
  await expect(count).not.toContainText("hidden");
  await expect(hide).toBeVisible();

  await hide.click();
  await expect(count).toContainText("1 hidden");
  await expect(show).toBeVisible();

  await show.click();
  await expect(count).not.toContainText("hidden");
  await expect(hide).toBeVisible();
}

test.describe(
  "a folder that looks empty, in the Library",
  { tag: "@native" },
  () => {
    test.beforeEach(() => {
      state.isEmpty = true;
      state.isShownAnyway = false;
      state.shown = [];
      state.found = [];
    });

    test("says what Settings says of it and counts its series as hidden", async ({
      page,
    }) => {
      await openLibrary(page);

      await expect(page.getByText(WORDS).first()).toBeVisible();
      await expect(page.locator("main [data-slot=series-count]")).toContainText(
        "1 hidden",
      );
    });

    test("offers each look's buttons and neither Choose it again nor Unlink it", async ({
      page,
      platform,
    }) => {
      await openLibrary(page);

      const buttons = page.getByRole("button", {
        name: /^(Show them anyway|Find the folder|Show the folder, Old comics|Show in folder, Old comics)$/u,
      });
      await expect(buttons).toHaveText(
        platform === "android"
          ? ["Show the folder", "Find the folder"]
          : platform === "ios"
            ? ["Show them anyway", "Find the folder"]
            : ["Show them anyway", "Find the folder", "Show in folder"],
      );
      await expect(
        page.getByRole("button", { name: /^(Choose it again|Unlink it)$/u }),
      ).toHaveCount(0);
    });

    test("finds the folder again from its card", async ({ page }) => {
      await openLibrary(page);

      await page.getByRole("button", { name: "Find the folder" }).click();

      await expect.poll(() => state.found).toEqual([OLD_COMICS.folder.id]);
    });

    test("shows, hides and shows its series again from its card where offered", async ({
      page,
      platform,
    }) => {
      test.skip(
        platform === "android",
        "Android offers Find the folder instead",
      );
      await showAndHideSeries(page);
    });

    test("shows, hides and shows its series again from the iPad notice", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "iPad look");
      await page.setViewportSize({ width: 820, height: 1180 });
      await showAndHideSeries(page);
    });

    test("opens the folder in the file manager from its card", async ({
      page,
      platform,
    }) => {
      test.skip(platform === "ios", "iPhone offers no Show");
      await openLibrary(page);

      await page.getByRole("button", { name: SHOW }).click();

      await expect.poll(() => state.shown).toEqual([OLD_COMICS.folder.id]);
    });

    test("returns focus to the Library and lists its series again once its books are back", async ({
      page,
    }) => {
      await recoverWithFocusInCard(page);

      await expect(
        page.locator("main [data-slot=series-count]"),
      ).not.toContainText("hidden");
    });

    test("returns focus to the Library when its tablet notice clears", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android" && platform !== "ios", "tablet looks");
      await page.setViewportSize({ width: 820, height: 1180 });
      await recoverWithFocusInCard(page);
    });

    test.describe("on Windows", () => {
      test.use({ platform: "windows" });
      test.skip(
        ({ browserName, isMobile }) => browserName !== "chromium" || isMobile,
      );

      test("returns focus to the Library when its info bar clears", async ({
        page,
      }) => {
        await recoverWithFocusInCard(page);
      });

      test("shows, hides and shows its series again from the info bar", async ({
        page,
      }) => {
        await showAndHideSeries(page);
      });
    });

    test("leaves focus on a Library control outside the card", async ({
      page,
    }) => {
      await openLibrary(page);
      const history = page.getByRole("link", { name: "History", exact: true });
      await history.focus();
      await expect(history).toBeFocused();

      await bringBooksBack(page);

      await expect(history).toBeFocused();
    });

    test("leaves focus in the open Sort and filter dialog", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android" && platform !== "ios", "phone dialog");
      await openLibrary(page);
      await openSortAndFilter(page);
      const sort = page
        .getByRole("dialog", { name: "Sort and filter" })
        .getByRole("combobox", { name: "Sort by" });
      await sort.focus();
      await expect(sort).toBeFocused();

      await bringBooksBack(page);

      await expect(sort).toBeFocused();
    });
  },
);
