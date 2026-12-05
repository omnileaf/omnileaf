import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  zoomTextLikeAndroid,
} from "./fixtures.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";

const PREVIEW = {
  ticket: "picked-backup",
  preview: { books: 12, series: 4, bookmarks: 3, categories: 2 },
};
const STORAGE = "/settings/storage";
const BACKUP = "/settings/storage/backup";
const BACKUP_ROW = "Backup and restore";
const RESTORE_A_BACKUP = "Restore a backup";
const SCOPE =
  "Saves your reading progress, bookmarks, categories, tags, series edits and Library settings.";
const EXCLUSIONS = "Book files aren’t included. The file isn’t encrypted.";
const RESTORED =
  "Library restored. Link the same book folders to bring your books back.";
const RESTORE_FAILED = "Couldn’t restore the backup. Nothing was changed.";
const TEST_SCALE = 2;

type Selection = Awaited<ReturnType<FakeBackend["chooseLibraryBackup"]>>;

let fresh = false;
let progress = 8;
let picks = 0;
let discarded: string[] = [];
let exportAnswer: () => Promise<boolean> = () => Promise.resolve(true);
let chooseAnswer: () => Promise<Selection> = () => Promise.resolve(PREVIEW);
let confirmAnswer: () => Promise<null> = () => {
  progress = 12;
  return Promise.resolve(null);
};

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    firstLaunchFinished: () => !fresh,
    exportLibraryBackup: () => exportAnswer(),
    chooseLibraryBackup: () => {
      picks += 1;
      return chooseAnswer();
    },
    confirmLibraryBackupRestore: () => confirmAnswer(),
    discardLibraryBackupRestore: (ticket) => {
      discarded.push(ticket);
      return null;
    },
  },
});

testOnlyInItsWebview("android");

test.beforeEach(() => {
  fresh = false;
  progress = 8;
  picks = 0;
  discarded = [];
  exportAnswer = () => Promise.resolve(true);
  chooseAnswer = () => Promise.resolve(PREVIEW);
  confirmAnswer = () => {
    progress = 12;
    return Promise.resolve(null);
  };
});

function pageButton(page: Page, name: string): Locator {
  return page.getByRole("main").getByRole("button", { name, exact: true });
}

function exportButton(page: Page): Locator {
  return pageButton(page, "Export");
}

function restoreButton(page: Page): Locator {
  return pageButton(page, "Restore");
}

function preview(page: Page): Locator {
  return page.getByRole("alertdialog", { name: "Restore this backup?" });
}

function confirmButton(page: Page): Locator {
  return preview(page).getByRole("button", { name: "Restore", exact: true });
}

function held<T>(): PromiseWithResolvers<T> {
  return Promise.withResolvers<T>();
}

async function openBackupFromStorage(page: Page): Promise<void> {
  await page.getByRole("link", { name: BACKUP_ROW }).click();
  await expect(restoreButton(page)).toBeVisible();
}

test("opens library backup from Storage at 200% text", async ({ page }) => {
  test.skip(
    test.info().project.name.endsWith("-desktop"),
    "Android settings at a desktop width squeeze every page's column at 200% text",
  );
  await page.goto(STORAGE);
  await zoomTextLikeAndroid(page, TEST_SCALE);
  await openBackupFromStorage(page);

  await expect(exportButton(page)).toBeVisible();
  expect(await sidewaysOverflow(page, "[data-library-backup]")).toEqual([]);

  await restoreButton(page).click();
  await expect(preview(page)).toBeVisible();
  expect(await sidewaysOverflow(page, "[role=alertdialog]")).toEqual([]);
});

test("shows what a backup holds and two actions, and nothing else at rest", async ({
  page,
}) => {
  await page.goto(BACKUP);

  const backup = page.locator("[data-library-backup]");
  await expect(backup.locator("p")).toHaveText([SCOPE, EXCLUSIONS]);
  await expect(backup.getByRole("button")).toHaveText(["Export", "Restore"]);
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("a cancelled export says nothing, and a finished one says so", async ({
  page,
}) => {
  exportAnswer = () => Promise.resolve(false);
  await page.goto(BACKUP);
  await exportButton(page).click();
  await expect(exportButton(page)).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Backup exported")).toHaveCount(0);

  exportAnswer = () => Promise.resolve(true);
  await exportButton(page).click();

  await expect(page.getByText("Backup exported")).toBeVisible();
});

test("marks the pressed button busy and both unavailable while exporting, then says it failed", async ({
  page,
}) => {
  const writing = held<boolean>();
  exportAnswer = () => writing.promise;
  await page.goto(BACKUP);
  await exportButton(page).click();

  await expect(exportButton(page)).toHaveAttribute("aria-busy", "true");
  await expect(restoreButton(page)).toHaveAttribute("aria-disabled", "true");
  writing.reject(new CommandFailure("writeFailed"));

  await expect(page.getByText("Couldn’t export the backup")).toBeVisible();
  await expect(restoreButton(page)).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(page.locator("[data-library-backup] p")).toHaveText([
    SCOPE,
    EXCLUSIONS,
  ]);
});

test("still says an export finished after the page was left while it ran", async ({
  page,
}) => {
  const writing = held<boolean>();
  exportAnswer = () => writing.promise;
  await page.goto(STORAGE);
  await openBackupFromStorage(page);
  await exportButton(page).click();

  await page.goBack();
  writing.resolve(true);

  await expect(page.getByText("Backup exported")).toBeVisible();
});

test("refuses a file that isn't a backup and keeps the library", async ({
  page,
}) => {
  chooseAnswer = () => Promise.reject(new CommandFailure("invalidBackup"));
  await page.goto(BACKUP);
  await restoreButton(page).click();

  await expect(
    page.getByText("That file isn’t an Omnileaf backup"),
  ).toBeVisible();
  await expect(preview(page)).toHaveCount(0);
  expect(progress).toBe(8);
});

test("cancelling the file picker changes nothing and says nothing", async ({
  page,
}) => {
  chooseAnswer = () => Promise.resolve(null);
  await page.goto(BACKUP);
  await restoreButton(page).click();

  await expect(restoreButton(page)).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(preview(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(progress).toBe(8);
});

test("previews the four counts and what a restore replaces", async ({
  page,
}) => {
  await page.goto(BACKUP);
  await restoreButton(page).click();

  await expect(preview(page).getByRole("listitem")).toHaveText([
    "Books: 12",
    "Series: 4",
    "Bookmarks: 3",
    "Categories: 2",
  ]);
  await expect(preview(page)).toContainText(
    "This replaces your reading progress, bookmarks, categories, tags, series edits and Library settings on this phone.",
  );
  expect(progress).toBe(8);
});

test("cancelling the confirmation discards the chosen backup", async ({
  page,
}) => {
  await page.goto(BACKUP);
  await restoreButton(page).click();

  await preview(page).getByRole("button", { name: "Cancel" }).click();

  await expect(preview(page)).toHaveCount(0);
  await expect.poll(() => discarded).toEqual([PREVIEW.ticket]);
  expect(progress).toBe(8);
});

test("leaving the page with the confirmation open discards the chosen backup", async ({
  page,
}) => {
  await page.goto(STORAGE);
  await openBackupFromStorage(page);
  await restoreButton(page).click();
  await expect(preview(page)).toBeVisible();

  await page.goBack();

  await expect(preview(page)).toHaveCount(0);
  await expect.poll(() => discarded).toEqual([PREVIEW.ticket]);
  expect(progress).toBe(8);
});

test("a failed restore says nothing was changed and can be tried again", async ({
  page,
}) => {
  confirmAnswer = () => Promise.reject(new CommandFailure("restoreFailed"));
  await page.goto(BACKUP);
  await restoreButton(page).click();
  await confirmButton(page).click();

  await expect(page.getByText(RESTORE_FAILED)).toBeVisible();
  expect(progress).toBe(8);

  confirmAnswer = () => {
    progress = 12;
    return Promise.resolve(null);
  };
  await restoreButton(page).click();
  await confirmButton(page).click();
  await expect(page.getByText(RESTORED)).toBeVisible();
  expect(progress).toBe(12);
});

test("asks to close an open book before restoring", async ({ page }) => {
  confirmAnswer = () => Promise.reject(new CommandFailure("bookOpen"));
  await page.goto(BACKUP);
  await restoreButton(page).click();
  await confirmButton(page).click();

  await expect(
    page.getByText("Close the book you’re reading, then restore."),
  ).toBeVisible();
  expect(progress).toBe(8);
});

test("shows the confirmation busy while restoring, then keeps the restored state until folders are linked", async ({
  page,
}) => {
  const restoring = held<null>();
  confirmAnswer = () => restoring.promise;
  await page.goto(STORAGE);
  await openBackupFromStorage(page);
  await restoreButton(page).click();
  await confirmButton(page).click();

  await expect(confirmButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(exportButton(page)).toHaveAttribute("aria-disabled", "true");
  progress = 12;
  restoring.resolve(null);

  const backup = page.locator("[data-library-backup]");
  await expect(backup.locator("p")).toHaveText([RESTORED]);
  await expect(backup.getByRole("button")).toHaveText([
    "Link folders",
    "Export",
    "Restore",
  ]);

  await page.goBack();
  await openBackupFromStorage(page);
  await expect(backup.locator("p")).toHaveText([RESTORED]);

  await pageButton(page, "Link folders").click();
  await expect(page).toHaveURL(/\/settings\/library$/);
  await page.goBack();
  await page.goBack();
  await openBackupFromStorage(page);
  await expect(backup.locator("p")).toHaveText([SCOPE, EXCLUSIONS]);
});

test("discards a picker result that returns after leaving the page", async ({
  page,
}) => {
  const choosing = held<Selection>();
  chooseAnswer = () => choosing.promise;
  await page.goto(STORAGE);
  await openBackupFromStorage(page);
  await restoreButton(page).click();
  await expect.poll(() => picks).toBe(1);

  await page.goBack();
  await openBackupFromStorage(page);
  await expect(restoreButton(page)).toHaveAttribute("aria-disabled", "true");
  choosing.resolve(PREVIEW);

  await expect.poll(() => discarded).toEqual([PREVIEW.ticket]);
  await expect(preview(page)).toHaveCount(0);
  await expect(restoreButton(page)).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(picks).toBe(1);
  expect(progress).toBe(8);
});

test("restores from the Welcome step and continues to the Home step in order", async ({
  page,
}) => {
  fresh = true;
  progress = 0;
  await page.goto("/");
  await page.getByRole("button", { name: RESTORE_A_BACKUP }).click();
  await expect(
    page.getByRole("heading", { name: "Backup and restore" }),
  ).toBeVisible();
  await expect(exportButton(page)).toHaveCount(0);
  expect(picks).toBe(0);

  await restoreButton(page).click();
  await confirmButton(page).click();
  await pageButton(page, "Link folders").click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Where your library lives" }),
  ).toBeVisible();
  expect(progress).toBe(12);
  await page.goBack();
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
});

test.describe("on other platforms", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo("windows"),
      firstLaunchFinished: () => !fresh,
    },
  });

  test("offers no backup in Storage or on first launch", async ({ page }) => {
    await page.goto(STORAGE);
    await expect(page.getByRole("heading", { name: "Storage" })).toBeVisible();
    await expect(page.getByRole("link", { name: BACKUP_ROW })).toHaveCount(0);

    fresh = true;
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: "Get started" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: RESTORE_A_BACKUP }),
    ).toHaveCount(0);
  });

  test("sends the backup address to Storage", async ({ page }) => {
    await page.goto(BACKUP);

    await expect(page).toHaveURL(/\/settings\/storage$/);
    await expect(page.getByRole("heading", { name: "Storage" })).toBeVisible();
  });
});

test.describe("backup during Screenshot mode", () => {
  test("hides backup operations", async ({ page }) => {
    await turnOnScreenshotMode(page);
    await page.goto(BACKUP);
    await expect(
      page.getByText("Turn off Screenshot mode to back up or restore."),
    ).toBeVisible();
    await expect(restoreButton(page)).toHaveCount(0);
    await expect(exportButton(page)).toHaveCount(0);
  });
});
