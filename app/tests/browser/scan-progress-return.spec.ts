import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import { FakeFolderScans } from "./fake-folder-scans.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";

const SAMPLE_COMICS = {
  id: "2",
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
} as const;
const NO_CHANGES = {
  added: 0,
  updated: 0,
  moved: 0,
  removed: 0,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};
const READ_SO_FAR = { stage: "reading", scanned: 6, total: 20 } as const;

const scans = new FakeFolderScans();
let heldScan = Promise.withResolvers<undefined>();
let finishedScan = Promise.withResolvers<undefined>();

const FOLDER_SCANS_BACKEND = {
  libraryFolderScans: scans.list,
  forgetFolderScans: scans.forget,
} satisfies Partial<FakeBackend>;

function folders(page: Page): Locator {
  return page.getByRole("region", { name: "Folders" });
}

async function leaveAndComeBack(
  page: Page,
  whileAway: () => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  await page.getByRole("link", { name: /Manage tags/ }).click();
  await expect(
    page.getByRole("heading", { name: "Manage tags", level: 1 }),
  ).toBeVisible();
  await expect(folders(page)).toBeHidden();
  await whileAway();
  await page.goBack();
}

async function finishWhileAway(): Promise<void> {
  heldScan.resolve(undefined);
  await finishedScan.promise;
}

test.beforeEach(({ page }) => {
  scans.tellOn(page);
  heldScan = Promise.withResolvers<undefined>();
  finishedScan = Promise.withResolvers<undefined>();
});

test.afterEach(() => {
  heldScan.resolve(undefined);
});

test.describe("a folder being rescanned", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      ...FOLDER_SCANS_BACKEND,
      libraryFolders: () => ({ folders: [SAMPLE_COMICS], next: null }),
      rescanLibraryFolder: async (id, onProgress) => {
        const scan = await scans.start({ kind: "rescanning", folder: id });
        await scans.report(scan, onProgress, READ_SO_FAR);
        await heldScan.promise;
        const rescan = {
          id,
          name: SAMPLE_COMICS.name,
          outcome: { kind: "rescanned", ...NO_CHANGES },
        } as const;
        await scans.finish(scan, { kind: "rescanned", rescan });
        finishedScan.resolve(undefined);
        return rescan;
      },
    },
  });

  test.beforeEach(async ({ page }) => {
    await page.goto("/settings/library");
    await page.getByRole("button", { name: "Rescan Sample Comics" }).click();
    await expect(folders(page)).toContainText(
      "Checking Sample Comics for changes",
    );
  });

  test("shows its progress again on coming back while it runs", async ({
    page,
  }) => {
    await leaveAndComeBack(page);

    await expect(folders(page)).toContainText(
      "Checking Sample Comics for changes",
    );
    await expect(folders(page)).toContainText("6 of 20 books");
  });

  test("shows how it ended on coming back after it finished", async ({
    page,
  }) => {
    await leaveAndComeBack(page, finishWhileAway);

    await expect(folders(page)).toContainText("Sample Comics is up to date.");
  });
});

test.describe("a folder being added", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      ...FOLDER_SCANS_BACKEND,
      addLibraryFolder: async (onProgress) => {
        const scan = await scans.start({ kind: "adding" });
        await scans.report(scan, onProgress, {
          stage: "adding",
          name: SAMPLE_COMICS.name,
          location: SAMPLE_COMICS.location,
        });
        await scans.report(scan, onProgress, READ_SO_FAR);
        await heldScan.promise;
        return null;
      },
    },
  });

  test("shows the folder's count again on coming back while it is scanned", async ({
    page,
  }) => {
    await page.goto("/settings/library");
    await page.getByRole("button", { name: "Add a folder" }).click();
    const counting = folders(page)
      .getByRole("listitem")
      .filter({ hasText: SAMPLE_COMICS.name });
    await expect(counting).toContainText("6 of 20 books");

    await leaveAndComeBack(page);

    await expect(counting).toContainText("6 of 20 books");
  });
});

test.describe("a folder added from the library", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      ...FOLDER_SCANS_BACKEND,
      addLibraryFolder: async (onProgress) => {
        const scan = await scans.start({ kind: "adding" });
        await scans.report(scan, onProgress, READ_SO_FAR);
        await heldScan.promise;
        const added = {
          name: SAMPLE_COMICS.name,
          series: 0,
          books: 0,
          unreadableBooks: 0,
          unsupportedBooks: 0,
          unreadableFolders: 0,
        };
        await scans.finish(scan, { kind: "added", scan: added });
        finishedScan.resolve(undefined);
        return added;
      },
    },
  });

  test("says what the scan found on coming back after it finished", async ({
    page,
  }) => {
    await page.goto("/");
    const addFolder = page.getByRole("button", { name: "Add a folder" });
    await addFolder.click();
    await expect(addFolder).toBeDisabled();

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click();
    await expect(addFolder).toBeHidden();
    await finishWhileAway();
    await page.goBack();

    await expect(
      page.getByText("Found no books in Sample Comics."),
    ).toBeVisible();
  });
});
