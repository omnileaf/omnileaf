import {
  CommandFailure,
  commandsAsked,
  installFakeBackend,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import { tellScansTo } from "./fake-folder-scans.ts";
import {
  accessibilityViolations,
  adding,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  rescanning,
  sidewaysOverflow,
  test,
  tokenColour,
  zoomTextLikeAndroid,
} from "./fixtures.ts";

import { expectNoticeUp } from "./notice-shown.ts";
import { SCREENSHOT_MODE_SHORTCUT } from "./screenshot-mode-names.ts";
import { sampleLibraryOn } from "./screens.ts";
import { stopTheClock } from "./stopped-clock.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/storage/emulated/0/Documents/Omnileaf",
  isAvailable: true,
};
const COMICS: WireFolder = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location: "/storage/emulated/0/Comics",
  isAvailable: true,
};
const MANGA: WireFolder = {
  id: "3",
  kind: "linked",
  name: "Sample Manga",
  location: "SD card › Private Parent › Sample Manga",
  isAvailable: true,
};
const FOLDERS_BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  libraryFolders: () => ({ folders: [HOME, COMICS, MANGA], next: null }),
  libraryFolderVisibleBookCount: (id) => (id === COMICS.id ? 12 : 1),
};

const SCAN_CHANGED = "folder-scan-changed";
const UNDO_KEPT_MS = 10_000;
const LAST_MOMENT_MS = 100;
const SLIDES_OUT_MS = 300;
const COUNT_VISIBILITY_CHANGED = "folder-count-visibility-changed";
const NO_CHANGES = {
  added: 0,
  updated: 0,
  moved: 0,
  removed: 0,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

function completedRescan(folder: WireFolder) {
  return {
    scan: 21,
    revision: 1,
    task: {
      kind: "rescanning",
      folder: folder.id,
      step: {
        kind: "finished",
        result: {
          id: folder.id,
          name: folder.name,
          outcome: { kind: "rescanned", ...NO_CHANGES },
        },
      },
    },
  };
}

const ANDROID_BACKEND = {
  ...FOLDERS_BACKEND,
  appInfo: onPlatform("android").backend.appInfo,
};

const ICON_BUTTON = 40;
const BUTTON_GAP = 8;
const ROW_END = 366;
const ROW_INSET = 12;
const GROUP_GAP = 8;
const COUNTING_SPINNER = 16;
const SPINNER_TO_WORDS = 8;
const LARGEST_TEXT = 2;

test.use({ backend: FOLDERS_BACKEND });

test.describe(
  "Settings › Library on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    test("sets the home folder as a flat row, a 16px name over its path", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const section = page.getByRole("region", { name: "Home folder" });
      const name = section.getByRole("heading", { name: "Home folder" });

      await expect(section.locator("> div").first()).toHaveCSS(
        "border-top-width",
        "0px",
      );
      await expect(name).toHaveCSS("font-size", "16px");
      await expect(name).toHaveCSS("font-weight", "400");
      await expect(section.locator("code")).toHaveCSS("font-size", "14px");
    });

    test("shows each linked folder's book count and storage path", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const folders = page.getByRole("region", { name: "Folders" });

      await expect(folders.getByRole("listitem")).toHaveText([
        "Comics 12 books · Internal storage › Comics",
        "Sample Manga 1 book · SD card › Private Parent › Sample Manga",
      ]);
      await expect(
        page.getByRole("region", { name: "Home folder" }),
      ).not.toContainText(/\bbooks?\b/);
    });

    test("reads current counts after a scan completes during subscription setup", async ({
      context,
    }) => {
      const page = await context.newPage();
      tellScansTo(page);
      const opening = Promise.withResolvers<undefined>();
      const subscribed = Promise.withResolvers<undefined>();
      const received: number[] = [];
      let comicsCount = 2;
      await installFakeBackend(
        page,
        {
          ...ANDROID_BACKEND,
          libraryFolderVisibleBookCount: (id) => {
            if (id === COMICS.id) {
              received.push(comicsCount);
              return comicsCount;
            }
            return 1;
          },
        },
        async (event) => {
          if (event === SCAN_CHANGED) {
            opening.resolve(undefined);
            await subscribed.promise;
          }
        },
      );

      await page.goto("/settings/library");
      await opening.promise;
      expect(received).toEqual([]);

      comicsCount = 4;
      await emitFakeEvent(page, SCAN_CHANGED, completedRescan(COMICS));
      subscribed.resolve(undefined);

      await expect(
        page.getByText("4 books · Internal storage › Comics"),
      ).toBeVisible();
      expect(received).toEqual([4]);
    });

    for (const eventName of [COUNT_VISIBILITY_CHANGED, SCAN_CHANGED]) {
      test(`keeps the rows and actions when ${eventName} cannot be subscribed`, async ({
        context,
      }) => {
        const page = await context.newPage();
        let countRequests = 0;
        await installFakeBackend(
          page,
          {
            ...ANDROID_BACKEND,
            libraryFolderVisibleBookCount: () => {
              countRequests += 1;
              return 9;
            },
          },
          (event) =>
            event === eventName
              ? Promise.reject(new Error("Visibility event unavailable"))
              : Promise.resolve(),
        );

        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        await expect(folders.getByRole("listitem")).toHaveText([
          "Comics Internal storage › Comics",
          "Sample Manga SD card › Private Parent › Sample Manga",
        ]);
        await expect(
          folders.getByRole("button", { name: "Rescan Comics" }),
        ).toBeEnabled();
        await expect(
          folders.getByRole("button", { name: "Remove Comics" }),
        ).toBeEnabled();
        expect(countRequests).toBe(0);
      });
    }

    test("keeps the count and uses a stand-in path in Screenshot mode", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const folders = page.getByRole("region", { name: "Folders" });
      await expect(folders).toContainText("Internal storage › Comics");

      await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

      await expect(folders).toContainText(/12 books · \/Folder/);
      await expect(folders).not.toContainText(
        /Comics|Private Parent|Sample Manga|emulated|A123-B456/,
      );
    });

    test("keeps a removed folder's Undo for the designs' ten seconds", async ({
      page,
    }) => {
      await page.clock.install();
      await page.goto("/settings/library");
      const undo = page.getByRole("button", { name: "Undo", exact: true });
      const remove = page
        .getByRole("region", { name: "Folders" })
        .getByRole("button", { name: "Remove Comics" });
      await remove.waitFor();
      await stopTheClock(page);
      await remove.click();
      await expect(undo).toBeVisible();

      await page.clock.runFor(UNDO_KEPT_MS - LAST_MOMENT_MS);
      await expect(undo).toBeVisible();
      await page.clock.runFor(LAST_MOMENT_MS + SLIDES_OUT_MS);

      await expect(undo).toHaveCount(0);
    });

    test("takes a tap on Undo in every frame that shows it above the tabs", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const remove = page
        .getByRole("region", { name: "Folders" })
        .getByRole("button", { name: "Remove Comics" });
      await expect(remove).toBeVisible();
      const tabs = await boxOf(page.getByRole("navigation", { name: "Main" }));

      const frames = await remove.evaluate(async (button, tabsTop) => {
        (button as HTMLButtonElement).click();
        const seen: { isAboveTabs: boolean; isUnderTap: boolean }[] = [];
        let isRising = true;
        while (isRising) {
          await new Promise(requestAnimationFrame);
          const undo = [...document.querySelectorAll("button")].find(
            (each) => each.textContent.trim() === "Undo",
          );
          if (undo === undefined) {
            return [];
          }
          const box = undo.getBoundingClientRect();
          const middle = box.y + box.height / 2;
          const hit = document.elementFromPoint(box.x + box.width / 2, middle);
          seen.push({
            isAboveTabs: middle < tabsTop,
            isUnderTap: hit !== null && undo.contains(hit),
          });
          isRising =
            undo
              .closest("li")
              ?.getAnimations()
              .some(({ playState }) => playState === "running") === true;
        }
        return seen;
      }, tabs.y);

      const shown = frames.filter(({ isAboveTabs }) => isAboveTabs);
      expect(shown).not.toEqual([]);
      expect(shown.filter(({ isUnderTap }) => !isUnderTap)).toEqual([]);
    });

    test.describe("when count visibility changes", () => {
      let firstCount: PromiseWithResolvers<number>;
      let modeStored: PromiseWithResolvers<undefined>;
      let modeRequested: PromiseWithResolvers<undefined>;
      let countCalls: number;
      let isScreenshotMode: boolean;

      test.use({
        backend: {
          ...FOLDERS_BACKEND,
          libraryFolderVisibleBookCount: (id) => {
            if (id !== COMICS.id) {
              return 1;
            }
            countCalls += 1;
            return countCalls === 1
              ? firstCount.promise
              : isScreenshotMode
                ? 2
                : 12;
          },
          setScreenshotMode: async (on) => {
            modeRequested.resolve(undefined);
            await modeStored.promise;
            isScreenshotMode = on;
          },
        },
      });

      test.beforeEach(() => {
        firstCount = Promise.withResolvers();
        modeStored = Promise.withResolvers();
        modeRequested = Promise.withResolvers();
        countCalls = 0;
        isScreenshotMode = false;
      });

      test("waits for Screenshot mode and ignores the earlier count", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        await expect.poll(() => countCalls).toBe(1);

        await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
        await modeRequested.promise;
        await expect(folders).not.toContainText("Private Parent");
        firstCount.resolve(12);
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(1);

        await expect(folders).not.toContainText("12 books");
        expect(countCalls).toBe(1);

        modeStored.resolve(undefined);

        await expect(folders).toContainText(/2 books · \/Folder/);
        await expect(folders).not.toContainText("12 books");
      });

      test("invalidates populated counts when the engine signals a visibility change", async ({
        page,
      }) => {
        firstCount.resolve(12);
        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        await expect(folders).toContainText(
          "12 books · Internal storage › Comics",
        );

        isScreenshotMode = true;
        await emitFakeEvent(page, COUNT_VISIBILITY_CHANGED);

        await expect(folders).toContainText(
          "2 books · Internal storage › Comics",
        );
        await expect(folders).not.toContainText("12 books");
      });
    });

    test("keeps counts off at Android tablet width", async ({ context }) => {
      const page = await context.newPage();
      await page.setViewportSize({ width: 820, height: 1180 });
      let requested = 0;
      await installFakeBackend(page, {
        ...ANDROID_BACKEND,
        libraryFolderVisibleBookCount: () => {
          requested += 1;
          return 14;
        },
      });

      await page.goto("/settings/library");

      await expect(
        page.getByRole("region", { name: "Folders" }).getByRole("listitem"),
      ).toHaveText([
        "Comics Internal storage › Comics",
        "Sample Manga SD card › Private Parent › Sample Manga",
      ]);
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);
      expect(requested).toBe(0);
    });

    test.describe("with delayed and unavailable counts", () => {
      const inaccessible: WireFolder = {
        ...MANGA,
        id: "4",
        name: "Offline",
        location: "/storage/A123-B456/Offline",
        isAvailable: false,
      };
      let comicsCount: PromiseWithResolvers<number>;
      let mangaCount: PromiseWithResolvers<number>;
      let mangaRequested: PromiseWithResolvers<undefined>;
      let comicsReads: number;

      test.use({
        backend: {
          ...FOLDERS_BACKEND,
          libraryFolders: () => ({
            folders: [HOME, COMICS, MANGA, inaccessible],
            next: null,
          }),
          libraryFolderVisibleBookCount: (id) => {
            if (id === COMICS.id) {
              comicsReads += 1;
              if (comicsReads === 2) {
                throw new CommandFailure({
                  code: "internal",
                  message: "Count unavailable",
                });
              }
              return comicsReads === 1 ? comicsCount.promise : 8;
            }
            if (id === MANGA.id) {
              mangaRequested.resolve(undefined);
              return mangaCount.promise;
            }
            return 75;
          },
        },
      });

      test.beforeEach(() => {
        comicsCount = Promise.withResolvers();
        mangaCount = Promise.withResolvers();
        mangaRequested = Promise.withResolvers();
        comicsReads = 0;
      });

      test("shows zero only for a successful empty count and preserves unavailable status", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const rows = page
          .getByRole("region", { name: "Folders" })
          .getByRole("listitem");
        await mangaRequested.promise;
        await expect(rows).toHaveText([
          "Comics Internal storage › Comics",
          "Sample Manga SD card › Private Parent › Sample Manga",
          "Offline Not available · SD card › Offline",
        ]);

        comicsCount.resolve(0);
        await expect(rows.first()).toHaveText(
          "Comics 0 books · Internal storage › Comics",
        );

        await emitFakeEvent(page, "folder-scan-changed", {
          scan: 21,
          revision: 1,
          task: {
            kind: "rescanning",
            folder: COMICS.id,
            step: { kind: "failed", failure: "internal" },
          },
        });
        await expect.poll(() => comicsReads).toBe(2);
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(1);

        await expect(rows).toHaveText([
          "Comics Internal storage › Comics",
          "Sample Manga SD card › Private Parent › Sample Manga",
          "Offline Not available · SD card › Offline",
        ]);

        mangaCount.resolve(6);
        await expect(rows.nth(1)).toHaveText(
          "Sample Manga 6 books · SD card › Private Parent › Sample Manga",
        );

        await emitFakeEvent(page, SCAN_CHANGED, {
          ...completedRescan(COMICS),
          scan: 22,
        });

        await expect(rows.first()).toHaveText(
          "Comics 8 books · Internal storage › Comics",
        );
      });
    });

    test.describe("with changed folder contents", () => {
      const relinked: WireFolder = { ...COMICS, id: "5" };
      let linked: WireFolder | undefined;
      let comicsCount = 0;
      let countRequests: string[];
      let mangaCount = 0;
      let addsToExistingFolder: boolean;
      let isMangaFoundEmpty: boolean;

      test.use({
        backend: {
          ...FOLDERS_BACKEND,
          libraryFolders: () => ({
            folders:
              linked === undefined ? [HOME, MANGA] : [HOME, linked, MANGA],
            next: null,
          }),
          libraryFolderVisibleBookCount: (id) => {
            countRequests.push(id);
            return id === COMICS.id
              ? comicsCount
              : id === MANGA.id
                ? mangaCount
                : 4;
          },
          rescanLibraryFolder: rescanning((id) => ({
            id,
            name: MANGA.name,
            outcome: isMangaFoundEmpty
              ? { kind: "foundEmpty" }
              : { kind: "rescanned", ...NO_CHANGES, removed: 4 },
          })),
          libraryFolderBookCount: () => 4,
          removeBooksOfEmptiedFolder: () => {
            mangaCount = 0;
            return { kind: "removed", books: 4 };
          },
          removeLibraryFolder: () => {
            linked = undefined;
            return null;
          },
          addLibraryFolder: adding(async (report) => {
            if (addsToExistingFolder) {
              await report({
                stage: "adding",
                name: COMICS.name,
                location: COMICS.location,
              });
              comicsCount = 4;
            } else {
              linked = relinked;
            }
            return {
              name: relinked.name,
              series: 2,
              books: 4,
              unreadableBooks: 0,
              unsupportedBooks: 0,
              unreadableFolders: 0,
            };
          }),
        },
      });

      test.beforeEach(() => {
        linked = COMICS;
        comicsCount = 12;
        mangaCount = 4;
        addsToExistingFolder = false;
        isMangaFoundEmpty = true;
        countRequests = [];
      });

      test("refreshes only the count of the folder rescanned outside Settings", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        const row = folders.getByRole("listitem").filter({ hasText: "Comics" });
        await expect(row).toHaveText(
          "Comics 12 books · Internal storage › Comics",
        );
        await expect(folders).toContainText("4 books · SD card");
        countRequests = [];

        comicsCount = 15;
        await emitFakeEvent(page, SCAN_CHANGED, completedRescan(COMICS));

        await expect(row).toHaveText(
          "Comics 15 books · Internal storage › Comics",
        );
        await expect(folders).toContainText("4 books · SD card");
        expect(countRequests).toEqual([COMICS.id]);
      });

      test("keeps the full provider path from Looks empty through confirmed zero", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        const row = folders
          .getByRole("listitem")
          .filter({ hasText: MANGA.name });
        await expect(row).toHaveText(
          "Sample Manga 4 books · SD card › Private Parent › Sample Manga",
        );

        await row.getByRole("button", { name: "Rescan Sample Manga" }).click();

        await expect(row).toHaveText(
          "Sample Manga Looks empty · SD card › Private Parent › Sample Manga",
        );

        isMangaFoundEmpty = false;
        mangaCount = 0;
        await row.getByRole("button", { name: "Rescan Sample Manga" }).click();

        await expect(row).toHaveText(
          "Sample Manga 0 books · SD card › Private Parent › Sample Manga",
        );
      });

      test("updates the existing row after an Add completes", async ({
        page,
      }) => {
        addsToExistingFolder = true;
        comicsCount = 2;
        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        await expect(folders).toContainText(
          "Comics 2 books · Internal storage › Comics",
        );

        await folders.getByRole("button", { name: "Add a folder" }).click();

        await expect(folders).toContainText(
          "Comics 4 books · Internal storage › Comics",
        );
        await expect(folders.getByRole("listitem")).toHaveCount(2);
      });

      test("reconciles counts after an empty replacement scan snapshot", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        await expect(folders).toContainText(
          "Comics 12 books · Internal storage › Comics",
        );

        comicsCount = 8;
        await emitFakeEvent(page, "folder-scans-replaced", []);

        await expect(folders).toContainText(
          "Comics 8 books · Internal storage › Comics",
        );
      });

      test("restores the count on Undo and reads the count of a relinked folder", async ({
        page,
      }) => {
        await page.clock.install();
        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        const row = folders.getByRole("listitem").filter({ hasText: "Comics" });
        const remove = folders.getByRole("button", { name: "Remove Comics" });
        await expect(row).toHaveText(
          "Comics 12 books · Internal storage › Comics",
        );

        await remove.click();
        await expect(row).toHaveCount(0);
        await page.getByRole("button", { name: "Undo" }).click();
        await expect(row).toHaveText(
          "Comics 12 books · Internal storage › Comics",
        );

        await remove.click();
        await expectNoticeUp(page, "Comics removed");
        await page.clock.runFor(10_000);
        await expect.poll(() => linked).toBeUndefined();
        await folders.getByRole("button", { name: "Add a folder" }).click();

        await expect(row).toHaveText(
          "Comics 4 books · Internal storage › Comics",
        );
      });
    });

    test.describe("with age ratings hiding series", () => {
      let isSharedSeriesHidden: boolean;

      test.use({
        backend: {
          ...FOLDERS_BACKEND,
          libraryAdultContent: () => ({
            treatment: "hide",
            countsAgeRatings: true,
          }),
          libraryFolderVisibleBookCount: (id) =>
            isSharedSeriesHidden ? 0 : id === COMICS.id ? 12 : 1,
        },
      });

      test.beforeEach(() => {
        isSharedSeriesHidden = false;
      });

      test("refreshes another folder's count when a scan can hide their shared series", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        await expect(folders).toContainText(
          "Comics 12 books · Internal storage › Comics",
        );
        await expect(folders).toContainText("1 book · SD card");

        isSharedSeriesHidden = true;
        await emitFakeEvent(page, SCAN_CHANGED, completedRescan(MANGA));

        await expect(folders.getByRole("listitem")).toHaveText([
          "Comics 0 books · Internal storage › Comics",
          "Sample Manga 0 books · SD card › Private Parent › Sample Manga",
        ]);
      });
    });

    test.describe("with many folders waiting for counts", () => {
      const shelves = Array.from({ length: 6 }, (_, index): WireFolder => ({
        ...COMICS,
        id: String(index + 10),
        name: `Sample shelf ${String(index)}`,
        location: `/storage/emulated/0/Shelf${String(index)}`,
      }));
      let countRead: PromiseWithResolvers<number>;
      let requested: number;

      test.use({
        backend: {
          ...FOLDERS_BACKEND,
          libraryFolders: () => ({ folders: [HOME, ...shelves], next: null }),
          libraryFolderVisibleBookCount: () => {
            requested += 1;
            return countRead.promise;
          },
        },
      });

      test.beforeEach(() => {
        countRead = Promise.withResolvers();
        requested = 0;
      });

      test("limits concurrent reads and counts the remaining folders when slots open", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const folders = page.getByRole("region", { name: "Folders" });
        await expect(folders.getByRole("listitem")).toHaveCount(shelves.length);

        await expect.poll(() => requested).toBe(4);
        countRead.resolve(3);

        await expect(folders.getByRole("listitem")).toHaveText(
          shelves.map(
            (shelf, index) =>
              `${shelf.name} 3 books · Internal storage › Shelf${String(index)}`,
          ),
        );
      });
    });

    test.describe("with a long storage path", () => {
      const parent = "GeneratedSampleCollectionWithAnUnbrokenDirectoryName";
      test.use({
        backend: {
          ...FOLDERS_BACKEND,
          libraryFolders: () => ({
            folders: [
              HOME,
              { ...COMICS, location: `/storage/emulated/0/${parent}/Comics` },
              MANGA,
            ],
            next: null,
          }),
          libraryFolderVisibleBookCount: (id) => (id === COMICS.id ? 1234 : 1),
        },
      });

      test("wraps long paths with localized counts at narrow widths", async ({
        page,
      }) => {
        await page.setViewportSize({ width: 320, height: 844 });
        await page.addInitScript(() => {
          localStorage.setItem("omnileaf.language", "en-XA");
        });

        await page.goto("/settings/library");

        const plural = page.getByText(/1,234 ƀööķš.*GeneratedSampleCollection/);
        await expect(plural).toBeVisible();
        await expect(page.getByText(/1 ƀööķ·.*Sample Manga/)).toBeVisible();
        expect(
          await plural.evaluate((subtitle) => {
            const lineHeight = Number.parseFloat(
              getComputedStyle(subtitle).lineHeight,
            );
            return subtitle.getBoundingClientRect().height > lineHeight;
          }),
        ).toBe(true);
        expect(await sidewaysOverflow(page)).toEqual([]);
      });
    });

    test("heads Folders in the accent and runs each folder row edge to edge", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const heading = page.getByRole("heading", { name: "Folders" });
      const row = page.getByRole("listitem").filter({ hasText: "Comics" });

      await expect(heading).toHaveCSS("font-size", "14px");
      expect((await boxOf(row)).x).toBeLessThanOrEqual(1);
      await expect(row).toHaveCSS("border-top-width", "0px");
    });

    test("sets each folder row's 40px muted buttons 8px apart, level with its name", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const row = page.getByRole("listitem").filter({ hasText: "Comics" });
      const rescan = row.getByRole("button", { name: "Rescan Comics" });
      const remove = row.getByRole("button", { name: "Remove Comics" });
      const muted = await tokenColour(page, "--color-muted");

      const rowBox = await boxOf(row);
      const rescanBox = await boxOf(rescan);
      const removeBox = await boxOf(remove);

      expect([rescanBox.width, rescanBox.height]).toEqual([
        ICON_BUTTON,
        ICON_BUTTON,
      ]);
      expect(removeBox.x - (rescanBox.x + rescanBox.width)).toBe(BUTTON_GAP);
      expect(removeBox.x + removeBox.width).toBe(ROW_END);
      expect(rescanBox.y).toBe(rowBox.y + ROW_INSET);
      await expect(rescan).toHaveCSS("color", muted);
      await expect(remove).toHaveCSS("color", muted);
      await expect(row.locator('[data-icon="folder"]')).toHaveCSS(
        "color",
        muted,
      );
      expect((await boxOf(row.getByText("Comics", { exact: true }))).y).toBe(
        rowBox.y + ROW_INSET,
      );
    });

    test.describe("while a folder is being counted", () => {
      test.use({
        backend: sampleLibraryOn("android", {
          content: "designs",
          folders: "counting",
        }),
      });

      test("puts a 16px spinner before the count and the path, on one line under the name", async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto("/settings/library");
        const row = page.getByRole("listitem").filter({ hasText: "Counting…" });
        const name = await boxOf(row.getByText("Manga", { exact: true }));
        const line = row.getByText("Counting… 38 so far · SD card › Manga", {
          exact: true,
        });

        await expect(line).toBeVisible();
        const turning = row.locator('[data-slot="spinner"]');
        await turning.evaluate((element) => {
          for (const animation of element.getAnimations()) {
            animation.pause();
            animation.currentTime = 0;
          }
        });
        const spinner = await boxOf(turning);
        const words = await line.evaluate((element) => {
          const walker = document.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
          );
          let text = walker.nextNode();
          while (text !== null && text.textContent?.trim() === "") {
            text = walker.nextNode();
          }
          const range = document.createRange();
          range.selectNodeContents(text ?? element);
          return range.getClientRects()[0]?.left ?? 0;
        });
        await expect(
          row.getByText("SD card › Manga", { exact: true }),
        ).toHaveCount(0);
        expect([spinner.width, spinner.height]).toEqual([
          COUNTING_SPINNER,
          COUNTING_SPINNER,
        ]);
        expect(spinner.x).toBe(name.x);
        expect(words - (spinner.x + spinner.width)).toBe(SPINNER_TO_WORDS);
      });

      test("draws the counting indicator as an accent arc that turns at half speed under reduced motion", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const row = page.getByRole("listitem").filter({ hasText: "Counting…" });
        const spinner = row.locator('[data-slot="spinner"]');
        const accent = await tokenColour(page, "--color-native-progress-fill");
        const turns = () =>
          spinner.evaluate((element) =>
            element
              .getAnimations()
              .filter((animation) => animation instanceof CSSAnimation)
              .map(
                (animation) =>
                  `${animation.animationName} ${String(animation.effect?.getComputedTiming().duration)}`,
              ),
          );

        await expect(spinner.locator("[data-part=arc]")).toHaveCSS(
          "stroke",
          accent,
        );
        await expect(spinner.locator("[data-part=track]")).toHaveCount(0);
        const moving = await turns();
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect.poll(turns).toEqual(["spin 2000"]);

        expect(moving).toEqual(["spin 1000"]);
      });

      test("keeps the spinner beside the first line when the count and path wrap", async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto("/settings/library");
        await zoomTextLikeAndroid(page, LARGEST_TEXT);
        const row = page.getByRole("listitem").filter({ hasText: "Counting…" });
        const line = row.getByText("Counting… 38 so far · SD card › Manga", {
          exact: true,
        });
        await expect(line).toBeVisible();

        const { top, height, lineHeight } = await line.evaluate((element) => ({
          top: element.getBoundingClientRect().top,
          height: element.getBoundingClientRect().height,
          lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
        }));
        const spinner = await boxOf(row.locator('[data-slot="spinner"]'));

        expect(height).toBeGreaterThan(lineHeight);
        expect(spinner.y + spinner.height / 2).toBeCloseTo(
          top + lineHeight / 2,
          0,
        );
      });
    });

    test("leaves 8px under Add a folder before the next group's rule", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const add = page.getByRole("button", { name: "Add a folder" });
      const rescans = page
        .getByRole("button", { name: /^Rescan folders/ })
        .locator("xpath=ancestor::*[@data-settings-group][1]");

      const addBox = await boxOf(add);
      const rule = (await boxOf(rescans)).y;

      expect(rule - (addBox.y + addBox.height)).toBe(GROUP_GAP);
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto("/settings/library");
        await expect(
          page.getByRole("heading", { name: "Folders" }),
        ).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);
