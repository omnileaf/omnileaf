import type { Page } from "@playwright/test";

import { sampleBookId } from "../../src/lib/sample-library/sample-library.ts";
import { adding, expect, framesPassed, test } from "./fixtures.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { folderScans } from "./fake-folder-scans.ts";
import { goToStep } from "./first-launch-steps.ts";
import { followInApp } from "./follow-in-app.ts";
import { waitForTheBook } from "./reader-book.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";

const READER = `/read/${sampleBookId(4, 3)}`;
const FOLDER = { name: "Sample Shelf", location: "/media/Sample Shelf" };
const RESULT = {
  name: FOLDER.name,
  series: 3,
  books: 7,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};
const LINK_STEP = 2;
const FINDING = { stage: "finding", found: 3 } as const;

let isAndroid = false;
let finishTheScan: () => Promise<void> = () => Promise.resolve();

/** Android answers once an import is queued, and every other platform once its scan ends. */
const addsOnAndroid: FakeBackend["addLibraryFolder"] = async () => {
  const scan = await folderScans.startImport(FOLDER, {
    kind: "running",
    count: FINDING,
  });
  finishTheScan = () => folderScans.finishImport(scan, RESULT);
  return { scan };
};

const addsElsewhere: FakeBackend["addLibraryFolder"] = (kept, linkedBefore) => {
  const held = Promise.withResolvers<undefined>();
  const ended = adding(async (report) => {
    await report({ stage: "adding", ...FOLDER });
    await report(FINDING);
    await held.promise;
    return RESULT;
  })(kept, linkedBefore);
  finishTheScan = async () => {
    held.resolve(undefined);
    await ended;
  };
  return ended;
};

const library = sampleLibraryOn("linux");

test.use({
  backend: {
    ...library,
    libraryFolderScans: folderScans.list,
    forgetFolderScans: folderScans.forget,
    addLibraryFolder: (kept, linkedBefore) =>
      isAndroid
        ? addsOnAndroid(kept, linkedBefore)
        : addsElsewhere(kept, linkedBefore),
  },
});

test.beforeEach(async ({ page, platform }) => {
  isAndroid = platform === "android";
  await serveSampleArt(page);
});

function notice(page: Page, words: string) {
  return page.locator("[data-sonner-toast]").filter({ hasText: words });
}

const addedNotice = (page: Page) =>
  notice(page, "Added 7 books from Sample Shelf");
const progressCard = (page: Page) => notice(page, "Finding books");

async function openTheBook(page: Page): Promise<void> {
  await followInApp(page, READER);
  await waitForTheBook(page);
}

test(
  "tells what an added folder brought once the book opened meanwhile is closed",
  { tag: "@native" },
  async ({ page }) => {
    await page.goto("/settings/library");
    await page.getByRole("button", { name: "Add a folder" }).click();
    await expect(page.getByText(/Counting|Finding/).first()).toBeVisible();
    await openTheBook(page);
    await expect(progressCard(page)).toHaveCount(0);
    await finishTheScan();
    await expect(addedNotice(page)).toHaveCount(0);

    await followInApp(page, "/settings/library");

    await expect(addedNotice(page)).toHaveCount(1);
    await expect(progressCard(page)).toHaveCount(0);
    await expect(addedNotice(page)).toHaveCount(0, { timeout: 10_000 });
    await openTheBook(page);
    await followInApp(page, "/settings/library");
    await expect(
      page.getByRole("button", { name: "Add a folder" }),
    ).toBeVisible();
    await expect(addedNotice(page)).toHaveCount(0);
  },
);

test.describe("a folder added on the first launch", () => {
  let hasFinished = false;
  let scansRead = 0;

  test.use({
    backend: {
      ...library,
      firstLaunchFinished: () => hasFinished,
      finishFirstLaunch: () => {
        hasFinished = true;
        return null;
      },
      libraryFolderScans: () => {
        scansRead += 1;
        return folderScans.list();
      },
      forgetFolderScans: () => undefined,
      addLibraryFolder: (kept, linkedBefore) =>
        isAndroid
          ? addsOnAndroid(kept, linkedBefore)
          : addsElsewhere("untilForgotten", linkedBefore),
    },
  });

  test.beforeEach(() => {
    hasFinished = false;
  });

  test(
    "is not told again in the library, also while its scan is still kept",
    { tag: "@native" },
    async ({ page }) => {
      await goToStep(page, LINK_STEP);
      await page.getByRole("button", { name: "Add a folder" }).click();
      if (isAndroid) {
        const question = page.getByRole("alertdialog", {
          name: "Pick a folder",
        });
        await question.getByRole("button", { name: "Continue" }).click();
        await expect(question).toHaveCount(0);
      }
      await expect(page.getByText(/Counting|Finding/).first()).toBeVisible();
      await finishTheScan();
      await expect(page.getByText(/Counting|Finding/)).toHaveCount(0);
      const readBefore = scansRead;

      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.getByRole("button", { name: "Open my library" }).click();

      await expect(page).toHaveURL("/");
      await expect.poll(() => scansRead).toBeGreaterThan(readBefore + 1);
      await framesPassed(page);
      await expect(addedNotice(page)).toHaveCount(0);
    },
  );
});
