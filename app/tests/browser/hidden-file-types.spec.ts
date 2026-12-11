import type { Locator, Page } from "@playwright/test";

import type { FileType } from "../../src/lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
} from "./reader-book.ts";

const hidden = new Set<FileType>();
let rescans = 0;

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
      series: BOOK_SERIES_ID,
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
      hidden.delete(fileType);
      return null;
    },
    hiddenFileTypes: () => [...hidden].toSorted(),
    rescanLibraryFolders: () => {
      rescans += 1;
      return [];
    },
  } satisfies FakeBackend,
});

test.beforeEach(() => {
  hidden.clear();
  rescans = 0;
});

function hiddenTypesRow(page: Page): Locator {
  return page.getByRole("link", { name: /^Hidden file types/ });
}

function shownNotice(page: Page, type: string): Locator {
  return page.getByRole("listitem").filter({ hasText: `${type} files shown` });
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
  await expect.poll(() => rescans).toBe(LAUNCH_RESCANS);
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
    await expect.poll(() => rescans).toBe(LAUNCH_RESCANS + 1);
  },
);

test(
  "hides the type again on Undo and lists it once more",
  { tag: "@native" },
  async ({ page }) => {
    hidden.add("rar");
    await openHiddenTypes(page);
    await page.getByRole("button", { name: "Show RAR files again" }).click();

    await shownNotice(page, "RAR")
      .getByRole("button", { name: "Undo" })
      .click();

    await expect(typeRows(page)).toHaveText(["RAR Files ending in .rar"]);
    expect([...hidden]).toEqual(["rar"]);
    await expect.poll(() => rescans).toBe(LAUNCH_RESCANS + 2);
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

    await page.goto("/settings/library");

    await expect(
      page.getByRole("link", { name: /^18\+ content/ }),
    ).toBeVisible();
    await expect(hiddenTypesRow(page)).toHaveCount(0);
  },
);
