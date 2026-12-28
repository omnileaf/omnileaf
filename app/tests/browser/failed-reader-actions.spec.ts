import type { Locator, Page } from "@playwright/test";

import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  expectTheNoticeToLapse,
  expectTheNoticeToStay,
  notices,
  refused,
} from "./failed-actions.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  EXPANDED_MIN_WIDTH,
  fakeAppInfo,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  NOT_STARTED,
  pauseTheClock,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  READER_MORE,
} from "./reader-book.ts";

const reports = new ErrorReports();
const BOOKMARK_FAILURE = "Couldn’t change the bookmark on page 1";

function isWide(page: Page): boolean {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH;
}

test.beforeEach(() => {
  reports.clear();
});

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

const REFUSING_WRITES: FakeBackend = {
  ...readerBackend(DEFAULT_BACKEND),
  openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: [] }),
  markBooksUndoable: refused,
  bookmarkPages: refused,
  addBookmarksUndoable: refused,
  offerInterfaceErrorReport: reports.offer,
};

async function openMore(page: Page): Promise<Locator> {
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  const more = isWide(page) ? page.getByRole("menu") : page.getByRole("dialog");
  await settle(more);
  return more;
}

async function markReadIn(more: Locator): Promise<void> {
  await more
    .getByRole("menuitem", { name: "Mark read" })
    .or(more.getByRole("button", { name: "Mark read" }))
    .click();
}

function bookmarkThisPage(page: Page): Locator {
  return page
    .locator("main > header")
    .getByRole("button", { name: "Bookmark this page" });
}

function bookmarkRetry(page: Page): Locator {
  return notices(page)
    .filter({ hasText: BOOKMARK_FAILURE })
    .getByRole("button", { name: "Try again" });
}

test.describe("a book in a library that refuses writes", () => {
  test.use({ backend: REFUSING_WRITES });

  test("says Mark read failed, in one notice and no error dialog", async ({
    page,
  }) => {
    await openBook(page);

    await markReadIn(await openMore(page));

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t mark the book as read. Try again.",
      reports,
    );
  });

  test("says the bookmark wasn't kept, in one notice and no error dialog", async ({
    page,
  }) => {
    await openBook(page);

    await pressControl(bookmarkThisPage(page));

    await expectOnlyTheFailureNotice(page, BOOKMARK_FAILURE, reports);
    await expect(bookmarkThisPage(page)).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(bookmarkRetry(page)).toBeVisible();
  });
});

test.describe(
  "a book in a library that refuses writes, on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: REFUSING_WRITES });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android shows one notice at a time");
    });

    test("lets the warning that Mark read failed go by itself", async ({
      page,
    }) => {
      await openBook(page);
      const more = await openMore(page);
      await page.clock.install();

      await markReadIn(more);

      await expectTheNoticeToLapse(
        page,
        "Couldn’t mark the book as read. Try again.",
      );
    });

    test("keeps bookmark Retry while the app is hidden and lets it lapse after returning", async ({
      page,
    }) => {
      await page.clock.install();
      await openBook(page);
      await pauseTheClock(page);

      await bookmarkThisPage(page).click();

      await expect(bookmarkRetry(page)).toBeVisible();
      await page.mouse.move(0, 0);
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value: "hidden",
        });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await expectTheNoticeToStay(page, BOOKMARK_FAILURE);
      await page.evaluate(() => {
        Reflect.deleteProperty(document, "visibilityState");
        document.dispatchEvent(new Event("visibilitychange"));
      });

      await expectTheNoticeToLapse(page, BOOKMARK_FAILURE);
      await expect(bookmarkRetry(page)).toHaveCount(0);
    });
  },
);

const FILE_NAME = `${BOOK_TITLE}.cbr`;
const SHOW_FILE_BUTTON = /^Show (the file|in folder)$/;

const UNSUPPORTED: FakeBackend = {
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
  bookFile: () => ({ name: FILE_NAME, fileType: "cbr" }),
  hideFilesLike: refused,
  showBookInFolder: refused,
  offerInterfaceErrorReport: reports.offer,
};

test.describe("a file this version can't open, when the core refuses", () => {
  test.use({ backend: UNSUPPORTED });

  async function openUnsupportedFile(page: Page): Promise<void> {
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Omnileaf can’t open this file",
      }),
    ).toBeFocused();
  }

  test("says hiding the files failed and leaves Hide files like this available", async ({
    page,
  }) => {
    await openUnsupportedFile(page);
    const hide = page.getByRole("button", { name: "Hide files like this" });

    await hide.click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t hide that file type. Try again.",
      reports,
    );
    await expect(hide).not.toHaveAttribute("aria-disabled", "true");
  });

  test("says the folder couldn't be opened, in one notice and no error dialog", async ({
    page,
  }) => {
    await openUnsupportedFile(page);

    await page.getByRole("button", { name: SHOW_FILE_BUTTON }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t open the folder. Try again.",
      reports,
    );
  });
});

test.describe("a file type hidden from a book this version can't open", () => {
  test.use({
    backend: {
      ...UNSUPPORTED,
      hideFilesLike: () => "cbr",
      showFileType: refused,
    },
  });

  test("says the Undo failed, in one notice and no error dialog", async ({
    page,
  }) => {
    await page.goto(`/read/${BOOK_ID}`);
    await page.getByRole("button", { name: "Hide files like this" }).click();

    await page
      .getByRole("region", { name: /^Notifications/u })
      .getByRole("button", { name: "Undo" })
      .click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t undo. Try again.",
      reports,
    );
  });
});

test.describe("the system's settings, when they can't be opened", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo("android"),
      libraryFolders: () => ({ folders: [], next: null }),
      openSystemSettings: () => {
        throw new CommandFailure({
          code: "systemSettingsUnavailable",
          message: "the system's settings could not be opened",
        });
      },
      offerInterfaceErrorReport: reports.offer,
    },
  });

  test("says so in one notice and no error dialog", async ({ page }) => {
    await page.goto("/settings/privacy/permissions");

    await page.getByRole("button", { name: /^Open Android settings/ }).click();

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t open the system’s settings. Try again.",
      reports,
    );
  });
});
