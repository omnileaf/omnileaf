import { TauriEvent } from "@tauri-apps/api/event";
import type { Locator, Page } from "@playwright/test";

import type {
  DropMode,
  DropOutcome,
  DropSummary,
  FolderScan,
} from "../../src/lib/ipc/bindings.ts";
import {
  ErrorReports,
  expectOnlyTheFailureNotice,
  refused,
} from "./failed-actions.ts";
import { saveButton } from "./folder-order-dialog.ts";
import {
  CommandFailure,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  folderScans,
  test,
} from "./fixtures.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";
import { BOOK_ID, NOT_STARTED, readerBook, servePages } from "./reader-book.ts";

const DRAG_ENTER = TauriEvent.DRAG_ENTER;
const DRAG_DROP = TauriEvent.DRAG_DROP;
const DRAG_LEAVE = TauriEvent.DRAG_LEAVE;
const PATHS = [
  "/home/reader/Downloads/One.cbz",
  "/home/reader/Downloads/Two.cbz",
];

const USABLE: DropSummary = {
  first: "One.cbz",
  more: 1,
  totalKilobytes: 45_000,
  refused: [],
};
const ALL_REFUSED: DropSummary = {
  first: null,
  more: 0,
  totalKilobytes: 0,
  refused: [
    { name: "notes.pdf", reason: "notAComic" },
    { name: "Volume 6.cbr", reason: "typeNotReadYet" },
  ],
};
const ADDED: DropOutcome = {
  kind: "added",
  folders: [
    {
      name: "Downloads",
      series: 1,
      books: 12,
      unreadableBooks: 0,
      unsupportedBooks: 0,
      unreadableFolders: 0,
    },
  ],
};

const dropped: { paths: string[]; mode: DropMode }[] = [];

function backendFor(summary: DropSummary): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("linux"),
    openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
    inspectDrop: () => summary,
    dropFiles: (paths, mode) => {
      dropped.push({ paths, mode });
      return mode === "readNow"
        ? { kind: "reading", book: BOOK_ID, isInLibrary: false }
        : ADDED;
    },
  };
}

async function dragOver(
  page: Page,
  paths: string[],
  shown: Locator,
): Promise<void> {
  await expect(async () => {
    await emitFakeEvent(page, DRAG_ENTER, { paths, position: { x: 1, y: 1 } });
    await expect(shown).toBeVisible({ timeout: 500 });
  }).toPass();
}

async function dropOn(
  page: Page,
  target: Locator,
  paths = PATHS,
): Promise<void> {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error("the drop target has no box");
  }
  const ratio = await page.evaluate(() => window.devicePixelRatio);
  await emitFakeEvent(page, DRAG_DROP, {
    paths,
    position: {
      x: (box.x + box.width / 2) * ratio,
      y: (box.y + box.height / 2) * ratio,
    },
  });
}

test.beforeEach(async ({ page }) => {
  dropped.length = 0;
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test.describe("with comic files dragged over the window", () => {
  test.use({ backend: backendFor(USABLE) });

  test("names the first file, how many more there are and their size", async ({
    page,
  }) => {
    await dragOver(page, PATHS, page.getByText("Read now"));

    await expect(page.getByText("One.cbz and 1 more · 45 MB")).toBeVisible();
    await expect(page.getByText("Read now")).toBeVisible();
    await expect(page.getByText("Add to your library")).toBeVisible();
  });

  test("goes away when the drag leaves", async ({ page }) => {
    await dragOver(page, PATHS, page.getByText("Read now"));
    await expect(page.getByText("Read now")).toBeVisible();

    await emitFakeEvent(page, DRAG_LEAVE);

    await expect(page.getByText("Read now")).toBeHidden();
  });

  test("opens the first file when dropped on Read now", async ({ page }) => {
    await servePages(page);
    await dragOver(page, PATHS, page.getByText("Read now"));
    const readNow = page.locator('[data-drop-target="readNow"]');
    await expect(readNow).toBeVisible();

    await dropOn(page, readNow);

    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
    expect(dropped).toEqual([{ paths: PATHS, mode: "readNow" }]);
  });

  test("links the files' folder when dropped on Add to your library", async ({
    page,
  }) => {
    await dragOver(page, PATHS, page.getByText("Read now"));
    const add = page.locator('[data-drop-target="add"]');
    await expect(add).toBeVisible();

    await dropOn(page, add);

    await expect(page.getByText("Added 12 books from Downloads")).toBeVisible();
    expect(dropped).toEqual([{ paths: PATHS, mode: "add" }]);
    await expect(
      page.getByRole("button", { name: /^Choose reading order for/ }),
    ).toHaveCount(0);
  });

  test("copies the files when dropped on Copy into your home folder, without Alt", async ({
    page,
  }) => {
    await dragOver(page, PATHS, page.getByText("Read now"));
    const copy = page.locator('[data-drop-target="copy"]');
    await expect(copy).toContainText("Copy into your home folder");

    await dropOn(page, copy);

    expect(dropped).toEqual([{ paths: PATHS, mode: "copy" }]);
  });

  test("copies the files instead while the page sees Alt held", async ({
    page,
  }) => {
    await dragOver(page, PATHS, page.getByText("Read now"));
    const add = page.locator('[data-drop-target="add"]');
    await expect(add).toBeVisible();

    await page.keyboard.down("Alt");
    await expect(
      add.getByText("Copies them into your home folder instead."),
    ).toBeVisible();
    await dropOn(page, add);
    await page.keyboard.up("Alt");

    expect(dropped).toEqual([{ paths: PATHS, mode: "copy" }]);
  });

  test("takes the drop even while a dialog is open", async ({ page }) => {
    await servePages(page);
    await page.keyboard.press("Shift+Slash");
    await expect(
      page.getByRole("dialog", { name: "Keyboard shortcuts" }),
    ).toBeVisible();
    await dragOver(page, PATHS, page.getByText("Read now"));
    const readNow = page.locator('[data-drop-target="readNow"]');

    await dropOn(page, readNow);

    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
    expect(dropped).toEqual([{ paths: PATHS, mode: "readNow" }]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await dragOver(page, PATHS, page.getByText("Read now"));
      await expect(page.getByText("Read now")).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("with files the library cannot use dragged over the window", () => {
  test.use({ backend: backendFor(ALL_REFUSED) });

  test("explains why nothing would be added", async ({ page }) => {
    await dragOver(page, PATHS, page.getByText("Nothing added"));

    await expect(page.getByText("Nothing added")).toBeVisible();
    await expect(
      page.getByText("notes.pdf isn’t a comic or book Omnileaf reads."),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Volume 6.cbr is a comic type this version can’t read yet.",
      ),
    ).toBeVisible();
    await expect(page.getByText("Read now")).toBeHidden();
  });

  test("adds nothing when they are dropped", async ({ page }) => {
    await dragOver(page, PATHS, page.getByText("Nothing added"));
    await expect(page.getByText("Nothing added")).toBeVisible();

    await emitFakeEvent(page, DRAG_DROP, {
      paths: PATHS,
      position: { x: 200, y: 200 },
    });

    await expect(page.getByText("Nothing added")).toBeHidden();
    expect(dropped).toEqual([]);
  });
});

test.describe("with some files the library cannot use dragged over the window", () => {
  test.use({
    backend: backendFor({
      ...USABLE,
      refused: [{ name: "notes.pdf", reason: "notAComic" }],
    }),
  });

  test("offers the targets and counts the files that cannot be read", async ({
    page,
  }) => {
    await dragOver(page, PATHS, page.getByText("Read now"));

    await expect(page.getByText("1 file can’t be read here")).toBeVisible();
    await expect(
      page.getByText("notes.pdf isn’t a comic or book Omnileaf reads."),
    ).toBeVisible();
    await expect(page.getByText("Add to your library")).toBeVisible();
  });
});

test.describe("with files the core refuses to use", () => {
  const reports = new ErrorReports();

  test.use({
    backend: {
      ...backendFor(USABLE),
      dropFiles: refused,
      offerInterfaceErrorReport: reports.offer,
    },
  });

  test.beforeEach(() => {
    reports.clear();
  });

  test("says the files couldn't be used, in one notice and no error dialog", async ({
    page,
  }) => {
    await dragOver(page, PATHS, page.getByText("Read now"));
    const add = page.locator('[data-drop-target="add"]');
    await expect(add).toBeVisible();

    await dropOn(page, add);

    await expectOnlyTheFailureNotice(
      page,
      "Couldn’t use those files. Try again.",
      reports,
    );
  });
});

test.describe("with the library open while a dropped folder is added", () => {
  const EMPTY_FOLDER = {
    name: "Downloads",
    series: 0,
    books: 0,
    unreadableBooks: 0,
    unsupportedBooks: 0,
    unreadableFolders: 0,
  };

  function droppingInto(scanned: FolderScan | "folderUnreadable"): FakeBackend {
    return {
      ...backendFor(USABLE),
      dropFiles: async (paths, mode) => {
        dropped.push({ paths, mode });
        await folderScans.add("never", () => Promise.resolve(scanned), "app");
        if (typeof scanned === "string") {
          throw new CommandFailure({
            code: scanned,
            message: "the folder could not be read",
          });
        }
        return { kind: "added", folders: [scanned] };
      },
    };
  }

  async function dropToAdd(page: Page): Promise<void> {
    await dragOver(page, PATHS, page.getByText("Read now"));
    const add = page.locator('[data-drop-target="add"]');
    await expect(add).toBeVisible();
    await dropOn(page, add);
    await expect.poll(() => dropped.length).toBe(1);
  }

  test.describe("with books in it", () => {
    test.use({
      backend: droppingInto({ ...EMPTY_FOLDER, series: 1, books: 12 }),
    });

    test("says once that the folder was added", async ({ page }) => {
      await dropToAdd(page);

      await expect(
        page.getByText("Added 12 books from Downloads"),
      ).toBeVisible();
      await expect(page.getByText("Added 12 books from Downloads")).toHaveCount(
        1,
      );
    });
  });

  test.describe("with no books in it", () => {
    test.use({ backend: droppingInto(EMPTY_FOLDER) });

    test("says once that it found no books", async ({ page }) => {
      await dropToAdd(page);

      await expect(
        page.getByText("Found no books in Downloads."),
      ).toBeVisible();
      await expect(page.getByText("Found no books in Downloads.")).toHaveCount(
        1,
      );
    });
  });

  test.describe("that can't be read", () => {
    test.use({ backend: droppingInto("folderUnreadable") });

    test("offers no folder picker for it", async ({ page }) => {
      await dropToAdd(page);
      await expect.poll(() => folderScans.list()).toEqual([]);

      await expect(page.getByText("Couldn’t read that folder")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Choose another folder" }),
      ).toHaveCount(0);
    });
  });
});

for (const masked of [false, true]) {
  test.describe(
    masked
      ? "multiple dropped folders in Screenshot mode"
      : "one dropped folder",
    () => {
      const folders = [
        { folder: "24", name: "Sample Shelf One" },
        ...(masked ? [{ folder: "25", name: "Sample Shelf Two" }] : []),
      ];
      const paths = folders.map(({ name }) => `/home/reader/${name}`);
      const scan = {
        series: 1,
        books: 1,
        unreadableBooks: 0,
        unsupportedBooks: 0,
        unreadableFolders: 0,
      };
      test.use({
        backend: {
          ...backendFor({ ...USABLE, first: folders[0]?.name ?? null }),
          dropFiles: () => ({
            kind: "added",
            folders: folders.map((folder) => ({ ...scan, ...folder })),
          }),
        },
      });

      test("asks for the reading order of each linked folder, one at a time, from the next visit on", async ({
        page,
      }) => {
        if (masked) {
          await turnOnScreenshotMode(page);
          await page.reload();
        }
        await dragOver(page, paths, page.getByText("Read now"));
        await dropOn(page, page.locator('[data-drop-target="add"]'), paths);

        const offers = page.getByRole("button", {
          name: /^Choose reading order for /,
        });
        await expect
          .poll(() =>
            page.evaluate(() =>
              localStorage.getItem("omnileaf.folderOrderOffers"),
            ),
          )
          .not.toBeNull();
        await expect(offers).toHaveCount(0);
        const nav = page.getByRole("navigation", { name: "Main" });
        await nav.getByRole("link", { name: "History" }).click();
        await expect(page).toHaveURL("/history");
        await nav.getByRole("link", { name: "Library" }).click();
        await expect(offers).toHaveCount(1);
        const first = await offers.getAttribute("aria-label");
        if (masked) {
          for (const { name } of folders) {
            await expect(
              page.getByRole("button", {
                name: `Choose reading order for ${name}`,
              }),
            ).toHaveCount(0);
          }
        } else {
          await expect(offers).toHaveAccessibleName(
            "Choose reading order for Sample Shelf One",
          );
        }
        await offers.click();
        const dialog = page.getByRole("dialog", { name: "Reading order" });
        await expect(dialog).toBeVisible();
        await dialog.getByRole("radio", { name: /^Manga/ }).click();
        await saveButton(dialog).click();
        await expect(offers).toHaveCount(folders.length - 1);
        if (masked) {
          await expect(offers).not.toHaveAccessibleName(first ?? "");
        }
      });
    },
  );
}
