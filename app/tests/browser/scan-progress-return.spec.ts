import type { Locator, Page } from "@playwright/test";

import {
  adding,
  DEFAULT_BACKEND,
  expect,
  folderScans,
  rescanning,
  test,
} from "./fixtures.ts";

const SAMPLE_COMICS = {
  id: "2",
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
} as const;
const SAMPLE_MANGA = {
  ...SAMPLE_COMICS,
  id: "3",
  name: "Sample Manga",
  location: "/media/Sample Manga",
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
const UP_TO_DATE = {
  id: SAMPLE_COMICS.id,
  name: SAMPLE_COMICS.name,
  outcome: { kind: "rescanned", ...NO_CHANGES },
} as const;
const NOTHING_FOUND = {
  name: SAMPLE_COMICS.name,
  series: 0,
  books: 0,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};
const READ_SO_FAR = { stage: "reading", scanned: 6, total: 20 } as const;
const CHECKING = "Checking Sample Comics for changes";
const IS_UP_TO_DATE = "Sample Comics is up to date.";

let heldScan = Promise.withResolvers<undefined>();
let finishedScan = Promise.withResolvers<undefined>();

const WITH_SAMPLE_COMICS = {
  ...DEFAULT_BACKEND,
  libraryFolders: () => ({ folders: [SAMPLE_COMICS], next: null }),
  rescanLibraryFolder: rescanning(async (_id, report) => {
    await report(READ_SO_FAR);
    await heldScan.promise;
    return UP_TO_DATE;
  }),
};

function folders(page: Page): Locator {
  return page.getByRole("region", { name: "Folders" });
}

async function leave(page: Page): Promise<void> {
  await page.getByRole("link", { name: /Manage tags/ }).click();
  await expect(
    page.getByRole("heading", { name: "Manage tags", level: 1 }),
  ).toBeVisible();
  await expect(folders(page)).toBeHidden();
}

async function finishTheScan(): Promise<void> {
  heldScan.resolve(undefined);
  await finishedScan.promise;
}

function finishingWhenTold<Result>(result: Result): () => Promise<Result> {
  return async () => {
    await heldScan.promise;
    finishedScan.resolve(undefined);
    return result;
  };
}

test.beforeEach(() => {
  heldScan = Promise.withResolvers<undefined>();
  finishedScan = Promise.withResolvers<undefined>();
});

test.afterEach(() => {
  heldScan.resolve(undefined);
});

test.describe("a folder rescanned from Settings › Library", () => {
  let listed: (typeof SAMPLE_COMICS | typeof SAMPLE_MANGA)[];
  let readReturningFolders: (() => Promise<undefined>) | undefined;
  let readReturningScans: (() => Promise<undefined>) | undefined;
  let scanTold = Promise.withResolvers<undefined>();
  const rescanSampleComics = rescanning(async (_id, report) => {
    await report(READ_SO_FAR);
    return finishingWhenTold(UP_TO_DATE)();
  });

  test.use({
    backend: {
      ...WITH_SAMPLE_COMICS,
      libraryFolders: async () => {
        await readReturningFolders?.();
        return { folders: listed, next: null };
      },
      libraryFolderScans: async () => {
        await readReturningScans?.();
        return folderScans.list();
      },
      rescanLibraryFolder: async (id, kept) => {
        const ended = await rescanSampleComics(id, kept);
        scanTold.resolve(undefined);
        return ended;
      },
    },
  });

  test.beforeEach(async ({ page }) => {
    listed = [SAMPLE_COMICS];
    readReturningFolders = undefined;
    readReturningScans = undefined;
    scanTold = Promise.withResolvers<undefined>();
    await page.goto("/settings/library");
    await page.getByRole("button", { name: "Rescan Sample Comics" }).click();
    await expect(folders(page)).toContainText(CHECKING);
  });

  function holdFolderListing(): {
    readonly asked: Promise<undefined>;
    readonly release: () => void;
  } {
    const asked = Promise.withResolvers<undefined>();
    const held = Promise.withResolvers<undefined>();
    readReturningFolders = () => {
      asked.resolve(undefined);
      return held.promise;
    };
    return {
      asked: asked.promise,
      release: () => {
        held.resolve(undefined);
      },
    };
  }

  test("shows its progress again on coming back while it runs", async ({
    page,
  }) => {
    await leave(page);
    await page.goBack();

    await expect(folders(page)).toContainText(CHECKING);
    await expect(folders(page)).toContainText("6 of 20 books");
  });

  test("shows how it ended on coming back after it finished", async ({
    page,
  }) => {
    await leave(page);
    await finishTheScan();
    await page.goBack();

    await expect(folders(page)).toContainText(IS_UP_TO_DATE);
  });

  test("shows how it ended before the returning folders were listed", async ({
    page,
  }) => {
    await leave(page);
    const listing = holdFolderListing();

    try {
      await page.goBack();
      await listing.asked;
      await finishTheScan();
      await scanTold.promise;
    } finally {
      listing.release();
    }

    await expect(folders(page)).toContainText(IS_UP_TO_DATE);
  });

  test("does not show a superseded completion on a second return", async ({
    page,
  }) => {
    await leave(page);
    const listing = holdFolderListing();
    const scansHeld = Promise.withResolvers<undefined>();
    readReturningScans = () => scansHeld.promise;
    listed.push(SAMPLE_MANGA);

    try {
      await page.goBack();
      await listing.asked;
      await finishTheScan();
      await scanTold.promise;
      await folderScans.rescan(SAMPLE_MANGA.id, "never", () =>
        Promise.resolve({
          ...UP_TO_DATE,
          id: SAMPLE_MANGA.id,
          name: SAMPLE_MANGA.name,
        }),
      );
      listing.release();
      await expect(folders(page)).toContainText("Sample Manga is up to date.");
      await leave(page);
    } finally {
      listing.release();
      scansHeld.resolve(undefined);
    }

    await expect.poll(() => folderScans.list()).toEqual([]);
    await page.goBack();

    await expect(
      page.getByRole("button", { name: "Rescan Sample Comics" }),
    ).toBeEnabled();
    await expect(folders(page)).not.toContainText(IS_UP_TO_DATE);
  });

  test("keeps a completion when leaving before the folder list loads", async ({
    page,
  }) => {
    await leave(page);
    const listing = holdFolderListing();

    try {
      await page.goBack();
      await listing.asked;
      await finishTheScan();
      await scanTold.promise;
      await leave(page);
    } finally {
      listing.release();
    }

    await page.goBack();

    await expect(folders(page)).toContainText(IS_UP_TO_DATE);
  });

  test("forgets a completion when the loaded list confirms its folder is gone", async ({
    page,
  }) => {
    await leave(page);
    const listing = holdFolderListing();
    listed = [];

    try {
      await page.goBack();
      await listing.asked;
      await finishTheScan();
      await scanTold.promise;
    } finally {
      listing.release();
    }

    await expect(folders(page)).toContainText("No folders linked.");
    await leave(page);

    await expect.poll(() => folderScans.list()).toEqual([]);
  });

  test("shows how it ended when it finishes after coming back", async ({
    page,
  }) => {
    await leave(page);
    await page.goBack();
    await expect(folders(page)).toContainText(CHECKING);

    await finishTheScan();

    await expect(folders(page)).toContainText(IS_UP_TO_DATE);
    await expect(folders(page)).not.toContainText(CHECKING);
  });

  test("forgets how it ended once the page that showed it is left", async ({
    page,
  }) => {
    await finishTheScan();
    await expect(folders(page)).toContainText(IS_UP_TO_DATE);

    await leave(page);
    await page.goBack();

    await expect(
      page.getByRole("button", { name: "Rescan Sample Comics" }),
    ).toBeEnabled();
    await expect(folders(page)).not.toContainText(IS_UP_TO_DATE);
  });
});

test.describe("a scan the page heard of before an older read came back", () => {
  let readAsked = Promise.withResolvers<undefined>();
  let readHeld = Promise.withResolvers<undefined>();

  test.use({
    backend: {
      ...WITH_SAMPLE_COMICS,
      rescanLibraryFolder: rescanning(async (_id, report) => {
        await report(READ_SO_FAR);
        return finishingWhenTold(UP_TO_DATE)();
      }),
      libraryFolderScans: async () => {
        const older = folderScans.list();
        readAsked.resolve(undefined);
        await readHeld.promise;
        return older;
      },
    },
  });

  test.beforeEach(() => {
    readAsked = Promise.withResolvers<undefined>();
    readHeld = Promise.withResolvers<undefined>();
  });

  test.afterEach(() => {
    readHeld.resolve(undefined);
  });

  test("keeps the newer state it heard", async ({ page }) => {
    await page.goto("/settings/library");
    await readAsked.promise;
    readHeld.resolve(undefined);
    await page.getByRole("button", { name: "Rescan Sample Comics" }).click();
    await expect(folders(page)).toContainText(CHECKING);
    await leave(page);
    readAsked = Promise.withResolvers<undefined>();
    readHeld = Promise.withResolvers<undefined>();
    await page.goBack();
    await readAsked.promise;

    await finishTheScan();
    await expect(folders(page)).toContainText(IS_UP_TO_DATE);
    readHeld.resolve(undefined);

    await expect(
      page.getByRole("button", { name: "Rescan Sample Comics" }),
    ).toBeEnabled();
    await expect(folders(page)).not.toContainText(CHECKING);
  });
});

test.describe("a folder rescanned by the app itself", () => {
  test.use({ backend: WITH_SAMPLE_COMICS });

  test("shows the rescan while it runs and keeps nothing once it ended", async ({
    page,
  }) => {
    await page.goto("/settings/library");
    await expect(folders(page)).toContainText(SAMPLE_COMICS.name);
    const rescan = folderScans.rescan(
      SAMPLE_COMICS.id,
      "never",
      async (report) => {
        await report(READ_SO_FAR);
        return finishingWhenTold(UP_TO_DATE)();
      },
    );
    await expect(folders(page)).toContainText(CHECKING);

    await leave(page);
    await finishTheScan();
    await rescan;
    await page.goBack();

    await expect(
      page.getByRole("button", { name: "Rescan Sample Comics" }),
    ).toBeEnabled();
    await expect(folders(page)).not.toContainText(IS_UP_TO_DATE);
  });
});

test.describe("a folder being added from Settings › Library", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      addLibraryFolder: adding(async (report) => {
        await report({
          stage: "adding",
          name: SAMPLE_COMICS.name,
          location: SAMPLE_COMICS.location,
        });
        await report(READ_SO_FAR);
        return finishingWhenTold(NOTHING_FOUND)();
      }),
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

    await leave(page);
    await page.goBack();

    await expect(counting).toContainText("6 of 20 books");
  });
});

test.describe("a folder added from the library", () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      addLibraryFolder: adding(async (report) => {
        await report(READ_SO_FAR);
        return finishingWhenTold(NOTHING_FOUND)();
      }),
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
    await finishTheScan();
    await page.goBack();

    await expect(
      page.getByText("Found no books in Sample Comics."),
    ).toBeVisible();
  });
});

test.describe("the toast of a folder added from the library", () => {
  const ADDED_BOOKS = {
    ...NOTHING_FOUND,
    series: 1,
    books: 12,
  };

  test.use({
    platform: "linux",
    backend: {
      ...DEFAULT_BACKEND,
      addLibraryFolder: adding(async (report) => {
        await report({
          stage: "adding",
          name: SAMPLE_COMICS.name,
          location: SAMPLE_COMICS.location,
        });
        await report(READ_SO_FAR);
        return finishingWhenTold(ADDED_BOOKS)();
      }),
    },
  });

  function scanToast(page: Page): Locator {
    return page
      .getByRole("region", { name: "Notifications F6" })
      .getByRole("listitem");
  }

  async function startAdding(page: Page): Promise<void> {
    await page.goto("/");
    await page.getByRole("button", { name: "Add a folder" }).click();
    await expect(scanToast(page)).toContainText("Finding books");
  }

  test("stays the same toast on another page and ends there", async ({
    page,
  }) => {
    await startAdding(page);
    const shown = await scanToast(page).elementHandle();

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "History" })
      .click();
    await expect(
      page.getByRole("button", { name: "Add a folder" }),
    ).toBeHidden();
    await finishTheScan();

    await expect(scanToast(page)).toContainText(
      "Added 12 books from Sample Comics",
    );
    expect(await shown.evaluate((toast) => toast.isConnected)).toBe(true);
    expect(await shown.textContent()).toContain("Added 12 books");
  });

  test("stays one toast from the library to Settings › Library", async ({
    page,
  }) => {
    await startAdding(page);
    const shown = await scanToast(page).elementHandle();

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click();
    await page
      .locator("main a[href='/settings/library']:visible")
      .first()
      .click();
    await expect(folders(page)).toBeVisible();

    await expect(scanToast(page)).toHaveCount(1);
    await finishTheScan();
    await expect(scanToast(page)).toContainText("Added 12 books");
    await expect(scanToast(page)).toHaveCount(1);
    expect(await shown.evaluate((toast) => toast.isConnected)).toBe(true);
  });
});
