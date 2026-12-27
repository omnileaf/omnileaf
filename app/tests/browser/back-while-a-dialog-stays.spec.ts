import type { Locator, Page } from "@playwright/test";

import type { SeriesDetails } from "../../src/lib/ipc/bindings.ts";
import {
  DEFAULT_BACKEND,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  selectByLongPress,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { cropDialog, croppingBackend, openReview } from "./panel-export.ts";
import { BOOK_ID, servePages } from "./reader-book.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";
import { AT_ONCE, clickThenBack, pressBack } from "./shell-backs.ts";

const LIBRARY = [
  ...sampleSeries(1).map((series) => ({
    ...series,
    id: SERIES_ID,
    title: SERIES_TITLE,
  })),
  ...sampleSeries(5, 2),
];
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
/** What the page last told Android, which closes the app without asking the page while there is nothing to go back to. */
let toldAndroid: boolean[] = [];

test.beforeEach(() => {
  shelf = new FakeShelf([{ state: "notStarted" }]);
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
    removeFromLibrary: () => new Promise<never>(() => undefined),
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

/** Opens the editor over the series, with the Library beneath that or nothing at all, and types a change nobody has saved. */
async function editUnsaved(
  page: Page,
  { overTheLibrary = false } = {},
): Promise<void> {
  if (overTheLibrary) {
    await page.goto("/");
    await page
      .getByRole("main")
      .getByRole("link", { name: new RegExp(SERIES_TITLE) })
      .first()
      .click();
  } else {
    await page.goto(`/series/${SERIES_ID}`);
  }
  await page
    .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Edit details…" }).click();
  await expect(title(page)).toBeVisible();
  await title(page).fill(DRAFT);
}

/** Whether a dialog is open, rather than still fading out on a busy machine after it closed. */
async function isOpen(dialog: Locator): Promise<boolean> {
  return dialog.and(dialog.page().locator("[data-state=open]")).isVisible();
}

async function expectTheDraft(page: Page): Promise<void> {
  await expect(page).toHaveURL(SERIES_URL);
  await expect(title(page)).toHaveValue(DRAFT);
}

test.describe("Back while a dialog may stay open", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform === "ios", "an iPhone swipes back instead");
  });

  test("leaves the app from the Library only once the dialog that removes series has gone", async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName === "webkit",
      "WebKit makes one step of any two asked for in one task",
    );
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

    const stayed = await pressBack(page, 4);

    expect(stayed).toEqual([true, true, true, true]);
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(LIBRARY_URL);
    await expect(page.getByRole("checkbox")).toHaveCount(0);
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

  test("has Android ask the page about Back from the first unsaved change on the page the app opened on, until it is taken back", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the editor is a page of its own on phones",
    );
    await page.goto(`/series/${SERIES_ID}/edit`);
    await expect(title(page)).toHaveValue(SERIES_TITLE);
    await expect.poll(() => toldAndroid.at(-1)).toBe(false);

    await title(page).fill(DRAFT);
    await expect.poll(() => toldAndroid.at(-1)).toBe(true);

    await title(page).fill(SERIES_TITLE);
    await expect.poll(() => toldAndroid.at(-1)).toBe(false);
  });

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

  for (const overTheLibrary of [false, true]) {
    const beneath = overTheLibrary ? "over the Library" : "with none beneath";
    for (const presses of [1, 2, 3]) {
      test(`has the next Back ask or stop asking after Keep editing and ${String(presses)} quick Backs, ${beneath}`, async ({
        page,
      }) => {
        await editUnsaved(page, { overTheLibrary });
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
        const isAsking = await isOpen(dialog);
        expect(await pressBack(page)).toEqual([true]);
        await expect(dialog).toBeVisible({ visible: !isAsking });
        await expectTheDraft(page);
      });
    }
  }
});

test.describe("Back while a panel is reviewed", { tag: "@native" }, () => {
  test.use({ backend: croppingBackend(onPlatform("android").backend) });

  test("goes back to the crop and keeps the app for quick Backs, with nothing beneath the reader", async ({
    page,
    platform,
  }) => {
    test.skip(platform === "ios", "an iPhone swipes back instead");
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const review = await openReview(page);
    await settle(review);

    const stayed = await pressBack(page, 3);

    expect(stayed).toEqual([true, true, true]);
    await expect(cropDialog(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
  });
});
