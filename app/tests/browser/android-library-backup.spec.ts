import type { Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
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
const RESTORE = "Restore from a file";
const TEST_SCALE = 2;

type Selection = Awaited<ReturnType<FakeBackend["chooseLibraryBackup"]>>;

let fresh = false;
let progress = 8;
let failRestore = false;
let picks = 0;
let exports = 0;
let discarded: string[] = [];
let selection: Promise<Selection>;
let exported: Promise<boolean> | undefined;
let refusesChoice = false;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    firstLaunchFinished: () => !fresh,
    exportLibraryBackup: () => {
      exports += 1;
      return exported ?? exports > 1;
    },
    chooseLibraryBackup: () => {
      picks += 1;
      if (refusesChoice) throw new Error("invalidBackup");
      return selection;
    },
    confirmLibraryBackupRestore: (ticket) => {
      if (ticket !== PREVIEW.ticket || failRestore)
        throw new Error("restore failed");
      progress = 12;
      return null;
    },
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
  failRestore = false;
  picks = 0;
  exports = 0;
  discarded = [];
  selection = Promise.resolve(PREVIEW);
  exported = undefined;
  refusesChoice = false;
});

function choose(page: Page): Promise<void> {
  return page.getByRole("button", { name: RESTORE }).click();
}

function preview(page: Page) {
  return page.getByRole("alertdialog", { name: "Restore this backup?" });
}

test("opens library backup from Storage at 200% text", async ({ page }) => {
  test.skip(
    test.info().project.name.endsWith("-desktop"),
    "Android settings at a desktop width squeeze every page's column at 200% text",
  );
  await page.goto(STORAGE);
  await zoomTextLikeAndroid(page, TEST_SCALE);
  await page.getByRole("link", { name: "Backup and restore" }).click();

  await expect(
    page.getByRole("button", { name: "Export backup" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: RESTORE })).toBeVisible();
  expect(await sidewaysOverflow(page, "[data-library-backup]")).toEqual([]);

  await choose(page);
  await expect(preview(page)).toContainText(
    "Books with progress or bookmarks: 12",
  );
  await expect(
    preview(page).getByRole("button", { name: "Cancel" }),
  ).toBeVisible();
  expect(await sidewaysOverflow(page, "[role=alertdialog]")).toEqual([]);
});

test("a cancelled export can be retried", async ({ page }) => {
  await page.goto(BACKUP);
  const save = page.getByRole("button", { name: "Export backup" });
  await save.click();
  await expect(save).toBeEnabled();
  await expect(page.getByText("Backup saved.")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);

  await save.click();
  await expect(page.getByText("Backup saved.")).toBeVisible();
});

test("shows working while an export runs, then its own failure", async ({
  page,
}) => {
  const waiting = Promise.withResolvers<boolean>();
  exported = waiting.promise;
  await page.goto(BACKUP);
  const save = page.getByRole("button", { name: "Export backup" });
  await save.click();

  await expect(page.getByRole("status")).toHaveText("Working…");
  await expect(save).toBeDisabled();
  await expect(page.getByRole("button", { name: RESTORE })).toBeDisabled();
  waiting.reject(new Error("write failed"));

  await expect(page.getByRole("alert")).toHaveText(
    "Couldn’t save the backup. Try again.",
  );
  await expect(save).toBeEnabled();
  await expect(page.getByText("Backup saved.")).toHaveCount(0);
});

test("refuses a file that is not a backup and keeps the library", async ({
  page,
}) => {
  refusesChoice = true;
  await page.goto(BACKUP);
  await choose(page);

  await expect(page.getByRole("alert")).toHaveText(
    "Couldn’t open this file as a backup.",
  );
  await expect(preview(page)).toHaveCount(0);
  expect(progress).toBe(8);
});

test("cancellation and failed restore preserve the old reading progress", async ({
  page,
}) => {
  await page.goto(BACKUP);
  selection = Promise.resolve(null);
  await choose(page);
  await expect(page.getByRole("button", { name: RESTORE })).toBeEnabled();
  expect(progress).toBe(8);

  selection = Promise.resolve(PREVIEW);
  await choose(page);
  await expect(preview(page)).toContainText("This replaces reading progress");
  await preview(page).getByRole("button", { name: "Cancel" }).click();
  await expect(preview(page)).toHaveCount(0);
  await expect.poll(() => discarded).toEqual([PREVIEW.ticket]);
  expect(progress).toBe(8);

  await choose(page);
  await page.goBack();
  await expect(preview(page)).toHaveCount(0);
  await expect.poll(() => discarded).toEqual([PREVIEW.ticket, PREVIEW.ticket]);
  expect(progress).toBe(8);

  await choose(page);
  failRestore = true;
  await preview(page).getByRole("button", { name: "Restore backup" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Couldn’t restore the backup",
  );
  expect(progress).toBe(8);

  await choose(page);
  failRestore = false;
  await preview(page).getByRole("button", { name: "Restore backup" }).click();
  await expect(page.getByText(/^Library restored/)).toBeVisible();
  expect(progress).toBe(12);
});

test("discards a picker result that returns after leaving the page", async ({
  page,
}) => {
  const waiting = Promise.withResolvers<Selection>();
  selection = waiting.promise;
  await page.goto(STORAGE);
  await page.getByRole("link", { name: "Backup and restore" }).click();
  await choose(page);
  await expect.poll(() => picks).toBe(1);

  await page.goBack();
  await page.getByRole("link", { name: "Backup and restore" }).click();
  await expect(page.getByRole("button", { name: RESTORE })).toBeDisabled();
  waiting.resolve(PREVIEW);

  await expect.poll(() => discarded).toEqual([PREVIEW.ticket]);
  await expect(preview(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: RESTORE })).toBeEnabled();
  expect(picks).toBe(1);
  expect(progress).toBe(8);
});

test("restores on a fresh launch and continues to folder linking", async ({
  page,
}) => {
  fresh = true;
  progress = 0;
  await page.goto("/");
  await choose(page);
  await expect(
    page.getByRole("heading", { name: "Backup and restore" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Export backup" })).toHaveCount(
    0,
  );
  expect(picks).toBe(0);

  await page.goBack();
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
  await choose(page);
  await choose(page);
  await preview(page).getByRole("button", { name: "Restore backup" }).click();
  await page.getByRole("button", { name: "Link book folders" }).click();
  await expect(
    page.getByRole("button", { name: "Add a folder" }),
  ).toBeVisible();
  expect(progress).toBe(12);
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
    await expect(
      page.getByRole("link", { name: "Backup and restore" }),
    ).toHaveCount(0);

    fresh = true;
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: "Get started" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: RESTORE })).toHaveCount(0);
  });
});

test.describe("backup during Screenshot mode", () => {
  test("hides backup operations", async ({ page }) => {
    await turnOnScreenshotMode(page);
    await page.goto(BACKUP);
    await expect(
      page.getByText("Turn off Screenshot mode to back up or restore."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: RESTORE })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Export backup" }),
    ).toHaveCount(0);
  });
});
