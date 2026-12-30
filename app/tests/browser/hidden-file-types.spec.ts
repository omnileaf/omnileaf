import type { Locator, Page } from "@playwright/test";

import type { FileType } from "../../src/lib/ipc/bindings.ts";
import { expectTheNoticeToLapse } from "./failed-actions.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, sidewaysOverflow, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
} from "./reader-book.ts";

const hidden = new Set<FileType>();
const rescansSaw: FileType[][] = [];
const heldRescans: (() => void)[] = [];
let holdsRescans = false;
let failsListing = false;
let failsShowing = false;

function listed(): FileType[] {
  return [...hidden].toSorted();
}

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    openBook: () => {
      throw new CommandFailure({
        code: "bookTypeUnsupported",
        message: "the book's file is of a type this version can't read yet",
      });
    },
    bookPlace: () => ({
      id: BOOK_ID,
      title: BOOK_TITLE,
      kind: null,
      numbers: null,
      series: BOOK_SERIES_ID,
      seriesNumber: 1,
      seriesTitle: BOOK_SERIES_TITLE,
      isInLibrary: true,
    }),
    bookFile: () => ({ name: `${BOOK_TITLE}.cbr`, fileType: "cbr" }),
    hideFilesLike: () => {
      hidden.add("cbr");
      return "cbr";
    },
    hideFileType: (fileType) => {
      hidden.add(fileType);
      return null;
    },
    showFileType: (fileType) => {
      if (failsShowing) {
        throw new CommandFailure({
          code: "internal",
          message: "the hidden file types could not be written",
        });
      }
      hidden.delete(fileType);
      return null;
    },
    hiddenFileTypes: () => {
      if (failsListing) {
        throw new CommandFailure({
          code: "internal",
          message: "the hidden file types could not be read",
        });
      }
      return listed();
    },
    rescanLibraryFolders: async () => {
      rescansSaw.push(listed());
      if (holdsRescans) {
        await new Promise<void>((release) => heldRescans.push(release));
      }
      return [];
    },
  } satisfies FakeBackend,
});

test.beforeEach(() => {
  hidden.clear();
  rescansSaw.length = 0;
  heldRescans.length = 0;
  holdsRescans = false;
  failsListing = false;
  failsShowing = false;
});

function hiddenTypesRow(page: Page): Locator {
  return page.getByRole("link", { name: /^Hidden file types/ });
}

function shownNotice(page: Page, type: string): Locator {
  return page.getByRole("listitem").filter({ hasText: `${type} files shown` });
}

/** Undoes from the notice with the mouse off the row first, as a finger is, since the row that slides under a resting mouse shows its hint over the notice. */
async function undoShowing(page: Page, type: string): Promise<void> {
  await page.mouse.move(0, 0);
  await shownNotice(page, type).getByRole("button", { name: "Undo" }).click();
}

function typeRows(page: Page): Locator {
  return page
    .getByRole("list", { name: "Hidden file types" })
    .getByRole("listitem");
}

const LAUNCH_RESCANS = 1;

async function openHiddenTypes(page: Page): Promise<void> {
  await page.goto("/settings/library");
  await hiddenTypesRow(page).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Hidden file types" }),
  ).toBeVisible();
  await expect.poll(() => rescansSaw.length).toBe(LAUNCH_RESCANS);
}

test(
  "finds a type hidden from the problem screen in Settings › Library",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto(`/read/${BOOK_ID}`);
    await page.getByRole("button", { name: "Hide files like this" }).click();
    await expect(
      page.getByRole("listitem").filter({ hasText: "CBR files hidden" }),
    ).toBeVisible();

    await page.goto("/settings/library");

    await expect(hiddenTypesRow(page)).toContainText("CBR");
    await hiddenTypesRow(page).click();
    await expect(page).toHaveURL(/\/settings\/library\/hidden-types$/);
    await expect(typeRows(page)).toHaveText(["CBR Files ending in .cbr"]);
  },
);

test(
  "shows the last type again, says none is hidden and moves focus there",
  { tag: "@native" },
  async ({ page }) => {
    hidden.add("rar");
    await openHiddenTypes(page);

    await page.getByRole("button", { name: "Show RAR files again" }).click();

    await expect(shownNotice(page, "RAR")).toBeVisible();
    await expect(page.getByText("No file types are hidden.")).toBeFocused();
    await expect(typeRows(page)).toHaveCount(0);
    expect([...hidden]).toEqual([]);
    await expect.poll(() => rescansSaw.length).toBe(LAUNCH_RESCANS + 1);
  },
);

test(
  "lets the warning that a type couldn't be shown again go by itself on an Android phone",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(platform !== "android", "Android shows one notice at a time");
    await page.clock.install();
    hidden.add("rar");
    failsShowing = true;
    await openHiddenTypes(page);

    await page.getByRole("button", { name: "Show RAR files again" }).click();

    await expectTheNoticeToLapse(
      page,
      "Couldn’t show RAR files again. Try again.",
    );
    await expect(typeRows(page)).toHaveText(["RAR Files ending in .rar"]);
  },
);

test(
  "hides the type again on Undo and lists it once more",
  { tag: "@native" },
  async ({ page }) => {
    hidden.add("rar");
    await openHiddenTypes(page);
    await page.getByRole("button", { name: "Show RAR files again" }).click();

    await undoShowing(page, "RAR");

    await expect(typeRows(page)).toHaveText(["RAR Files ending in .rar"]);
    expect([...hidden]).toEqual(["rar"]);
    await expect.poll(() => rescansSaw.length).toBe(LAUNCH_RESCANS + 2);
  },
);

test(
  "moves focus to the next type's button when one of two is shown again",
  { tag: "@native" },
  async ({ page }) => {
    hidden.add("cbr");
    hidden.add("rar");
    await openHiddenTypes(page);

    await page.getByRole("button", { name: "Show CBR files again" }).click();

    await expect(
      page.getByRole("button", { name: "Show RAR files again" }),
    ).toBeFocused();
    await expect(typeRows(page)).toHaveText(["RAR Files ending in .rar"]);
  },
);

test(
  "leaves the row out of Settings › Library once nothing is hidden",
  { tag: "@native" },
  async ({ page }) => {
    hidden.add("cbr");
    await openHiddenTypes(page);
    await page.getByRole("button", { name: "Show CBR files again" }).click();
    await expect(page.getByText("No file types are hidden.")).toBeVisible();

    await page.getByRole("link", { name: "Back to Library" }).click();

    await expect(
      page.getByRole("link", { name: /^18\+ content/ }),
    ).toBeVisible();
    await expect(hiddenTypesRow(page)).toHaveCount(0);
  },
);

test(
  "runs one rescan at a time for quick shows and Undos, the last seeing what was kept last",
  { tag: "@native" },
  async ({ page }) => {
    hidden.add("cbr");
    hidden.add("rar");
    await openHiddenTypes(page);
    holdsRescans = true;
    const showCbr = page.getByRole("button", { name: "Show CBR files again" });

    await showCbr.click();
    await undoShowing(page, "CBR");
    await expect(showCbr).toBeVisible();
    await showCbr.click();
    await expect(typeRows(page)).toHaveText(["RAR Files ending in .rar"]);

    expect(rescansSaw).toHaveLength(LAUNCH_RESCANS + 1);
    heldRescans.shift()?.();
    await expect.poll(() => rescansSaw.length).toBe(LAUNCH_RESCANS + 2);
    expect(rescansSaw.at(-1)).toEqual(["rar"]);
    heldRescans.shift()?.();
  },
);

test(
  "brings the row back to Settings › Library when Undo is tapped there",
  { tag: "@native" },
  async ({ page }) => {
    hidden.add("rar");
    await openHiddenTypes(page);
    await page.getByRole("button", { name: "Show RAR files again" }).click();
    await expect(page.getByText("No file types are hidden.")).toBeVisible();

    await page.getByRole("link", { name: "Back to Library" }).click();
    await expect(
      page.getByRole("link", { name: /^18\+ content/ }),
    ).toBeVisible();
    await expect(hiddenTypesRow(page)).toHaveCount(0);
    await undoShowing(page, "RAR");

    await expect(hiddenTypesRow(page)).toContainText("RAR");
  },
);

test(
  "wraps a long file type inside its row",
  { tag: "@native" },
  async ({ page }) => {
    const longType = "abcdefghijklmnopqrstuvwxyz0123456789abcd";
    hidden.add(longType);
    await openHiddenTypes(page);

    const title = page
      .getByRole("main")
      .getByText(longType.toUpperCase(), { exact: true });

    expect(
      await title.evaluate((shown) => shown.scrollWidth - shown.clientWidth),
    ).toBe(0);
    expect(await sidewaysOverflow(page, "body")).toEqual([]);
  },
);

test(
  "says the list couldn't be loaded, and loads it on Try again",
  { tag: "@native" },
  async ({ page }) => {
    hidden.add("cbr");
    failsListing = true;
    await page.goto("/settings/library/hidden-types");
    const failed = page
      .getByRole("alert")
      .filter({ hasText: "Couldn’t load the hidden file types." });
    await expect(failed).toBeVisible();

    failsListing = false;
    await failed.getByRole("button", { name: "Try again" }).click();

    await expect(typeRows(page)).toHaveText(["CBR Files ending in .cbr"]);
  },
);

test(
  "returns focus to the type's button when Undo lists it again",
  { tag: "@native" },
  async ({ page }) => {
    hidden.add("cbr");
    hidden.add("rar");
    await openHiddenTypes(page);
    await page.getByRole("button", { name: "Show CBR files again" }).click();

    await undoShowing(page, "CBR");

    await expect(
      page.getByRole("button", { name: "Show CBR files again" }),
    ).toBeFocused();
  },
);
