import type { Locator, Page } from "@playwright/test";

import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import {
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  selectByLongPress,
  settle,
  test,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { AT_ONCE, clickThenBack, pressBack } from "./shell-backs.ts";

const LIBRARY = sampleSeries(6);
const LIBRARY_URL = /\/$/;
const SERIES_URL = new RegExp(`/series/${SERIES_ID}`);
const DRAFT = "The Harbour Gate";
const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: null, edited: null },
  year: null,
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} satisfies SeriesDetails;

let shelf = new FakeShelf([{ state: "notStarted" }]);
let removal = Promise.withResolvers<undefined>();
/** What the page last told Android, which closes the app without asking the page while there is nothing to go back to. */
let toldAndroid: boolean[] = [];

test.beforeEach(() => {
  shelf = new FakeShelf([{ state: "notStarted" }]);
  removal = Promise.withResolvers<undefined>();
  toldAndroid = [];
});

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: onPlatform("android").backend.appInfo,
    librarySeries: pagedSeries(() => LIBRARY),
    librarySeriesCount: () => LIBRARY.length,
    seriesOverview: (id) => shelf.backend().seriesOverview(id),
    seriesBooks: (id, listing, after) =>
      shelf.backend().seriesBooks(id, listing, after),
    keepsDetailEdits: () => true,
    seriesDetails: () => DETAILS,
    previewRemoval: () => ({ books: 3, files: 3, folders: 1 }),
    removeFromLibrary: async () => {
      await removal.promise;
      return { removedSeries: 1, removedBooks: 3, files: [] };
    },
    followBackHistory: (canGoBack) => {
      toldAndroid.push(canGoBack);
      return null;
    },
  },
});

function title(page: Page): Locator {
  return page.getByRole("textbox", { name: "Title" });
}

function question(page: Page): Locator {
  return page.getByRole("alertdialog", { name: "Discard your changes?" });
}

/** Opens the editor with nothing but the series beneath it, and types a change nobody has saved. */
async function editUnsaved(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await page
    .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Edit details…" }).click();
  await expect(title(page)).toBeVisible();
  await title(page).fill(DRAFT);
}

async function expectTheDraft(page: Page): Promise<void> {
  await expect(page).toHaveURL(SERIES_URL);
  await expect(title(page)).toHaveValue(DRAFT);
}

test.describe("Back while a dialog may stay open", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform === "ios", "an iPhone swipes back instead");
  });

  test("never leaves the app from the Library while series are being removed, and does once they are", async ({
    page,
  }) => {
    await page.goto("/");
    await selectByLongPress(
      page,
      page.getByRole("list", { name: "Series" }).getByRole("listitem").nth(1),
    );
    await page
      .getByRole("group", { name: "Selected series" })
      .getByRole("button", { name: "Delete" })
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: "Remove from your library?",
    });
    await expect(dialog).toBeVisible();
    await settle(dialog);
    await dialog.getByRole("button", { name: "Remove" }).click();
    toldAndroid = [];

    const stayed = await pressBack(page, 4);

    expect(stayed).toEqual([true, true, true, true]);
    expect(toldAndroid).not.toContain(false);
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(LIBRARY_URL);

    removal.resolve(undefined);
    await expect(dialog).toBeHidden();
    await expect.poll(() => toldAndroid.at(-1)).toBe(false);
    expect(await pressBack(page)).toEqual([false]);
  });

  for (const presses of [1, 2, 3, 4]) {
    test(`keeps unsaved details and the app for ${String(presses)} quick Backs`, async ({
      page,
    }) => {
      await editUnsaved(page);
      toldAndroid = [];

      const stayed = await pressBack(page, presses);

      expect(stayed).toEqual(Array.from({ length: presses }, () => true));
      expect(toldAndroid).not.toContain(false);
      await expectTheDraft(page);
    });
  }

  test("leaves the app only for the Back after the series once the changes are discarded", async ({
    page,
  }) => {
    await editUnsaved(page);
    await pressBack(page);

    await question(page)
      .getByRole("button", { name: "Discard", exact: true })
      .click();
    await expect(question(page)).toBeHidden();
    await expect(title(page)).toBeHidden();

    await expect.poll(() => toldAndroid.at(-1)).toBe(false);
    expect(await pressBack(page)).toEqual([false]);
  });

  for (const presses of [1, 2, 3]) {
    test(`asks again on the first Back after Keep editing and ${String(presses)} quick Backs`, async ({
      page,
    }) => {
      await editUnsaved(page);
      await pressBack(page);
      const dialog = question(page);
      await expect(dialog).toBeVisible();
      await settle(dialog);

      const stayed = await clickThenBack(
        dialog.getByRole("button", { name: "Keep editing" }),
        { after: AT_ONCE, times: presses },
      );

      expect(stayed).toEqual(Array.from({ length: presses }, () => true));
      await expectTheDraft(page);
      const isAsking = await dialog.isVisible();
      expect(await pressBack(page)).toEqual([true]);
      await expect(dialog).toBeVisible({ visible: !isAsking });
      await expectTheDraft(page);
    });
  }
});
