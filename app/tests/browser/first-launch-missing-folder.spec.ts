import type { Locator, Page } from "@playwright/test";

import type { FolderProblem, Platform } from "../../src/lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { folderRow, goToStep } from "./first-launch-steps.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  rescanning,
  setTextScale,
  sidewaysOverflow,
  test as base,
} from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];
type WireMissing = Awaited<
  ReturnType<FakeBackend["missingLibraryFolders"]>
>[number];

const READY_STEP = 4;
const NAS_MANGA = { server: "nas", name: "nas/manga" };
const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/media/Omnileaf",
  isAvailable: true,
};
const COMICS: WireFolder = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location: "/media/Comics",
  isAvailable: true,
};
const MANGA: WireFolder = {
  id: "3",
  kind: "linked",
  name: "Manga",
  location: "/media/Manga",
  isAvailable: false,
};
const FIXES = {
  android: "Settings › Library",
  ios: "Link it again from Files in Settings › Library.",
  macos:
    "Allow Omnileaf in System Settings › Privacy & Security › Files and Folders, then Rescan.",
  windows:
    "Check that its drive is connected and you can open it in File Explorer, then Rescan.",
  linux: "Check that you can open it in your file manager, then Rescan.",
} satisfies Record<Platform, string>;

const NOTHING_CHANGED = {
  kind: "rescanned",
  added: 0,
  updated: 0,
  moved: 0,
  removed: 0,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
} as const;

const state = {
  folders: [] as WireFolder[],
  missing: [] as WireMissing[],
  waiting: [] as string[],
  asked: [] as string[],
  failsToTell: false,
};
const rescans: HeldReads = { isHolding: false, waiting: [] };

function missingAs(
  problem: FolderProblem,
  folder: WireFolder = MANGA,
): WireMissing {
  return {
    folder: { ...folder, isAvailable: false },
    problem,
    hiddenSeries: null,
    isShownAnyway: false,
  };
}

function bringBack(id: string): void {
  state.folders = state.folders.map((folder) =>
    folder.id === id ? { ...folder, isAvailable: true } : folder,
  );
  state.missing = state.missing.filter(({ folder }) => folder.id !== id);
}

const test = base.extend({
  backend: async ({ platform }, use) => {
    await use({
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo(platform ?? "linux"),
      firstLaunchFinished: () => false,
      libraryFolders: () => ({ folders: [...state.folders], next: null }),
      libraryFolderVisibleBookCount: () => 38,
      folderSeriesCount: () => 3,
      missingLibraryFolders: () => {
        if (state.failsToTell) {
          throw new CommandFailure({
            code: "internal",
            message: "the missing folders could not be read",
          });
        }
        return [...state.missing];
      },
      waitingLibraryFolders: () => state.waiting.splice(0),
      relocateLibraryFolder: (id) => {
        state.asked.push(`relocate ${id}`);
        bringBack(id);
        return {
          id,
          name: MANGA.name,
          outcome: NOTHING_CHANGED,
        };
      },
      signInToLibraryFolder: (id) => {
        state.asked.push(`sign in ${id}`);
        bringBack(id);
        return "signedIn";
      },
      showLibraryFolderInFileManager: (id) => {
        state.asked.push(`show ${id}`);
        return null;
      },
      rescanLibraryFolder: rescanning(async (id) => {
        state.asked.push(`rescan ${id}`);
        await answerOnceReleased(rescans);
        bringBack(id);
        return {
          id,
          name: MANGA.name,
          outcome: NOTHING_CHANGED,
        };
      }),
    });
  },
});

function alerts(page: Page): Locator {
  return page.getByRole("main").getByRole("alert");
}

async function openReady(page: Page, heading: string): Promise<void> {
  await goToStep(page, READY_STEP);
  await expect(
    page.getByRole("heading", { level: 1, name: heading, exact: true }),
  ).toBeVisible();
}

test.describe(
  "a folder that can't be read, at the last step of first launch",
  { tag: "@native" },
  () => {
    test.beforeEach(() => {
      state.folders = [HOME, COMICS, MANGA];
      state.missing = [];
      state.waiting = [];
      state.asked = [];
      state.failsToTell = false;
      rescans.isHolding = false;
    });

    test.afterEach(() => {
      releaseEvery(rescans);
    });

    test("says on Android that a folder isn't there, and finds it", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "the other platforms keep their fix");
      state.missing = [missingAs({ kind: "missing" })];
      await openReady(page, "Manga couldn’t be read");

      await expect(alerts(page)).toHaveCount(1);
      await expect(alerts(page)).toContainText("Manga isn’t there");
      await expect(alerts(page)).toContainText(
        "Its folder or drive may be disconnected.",
      );
      await expect(alerts(page)).not.toContainText("Settings › Library");
      await expect(alerts(page).getByRole("button")).toHaveText([
        "Find the folder",
      ]);

      await alerts(page).getByRole("button").click();

      await expect(alerts(page)).toHaveCount(0);
      expect(state.asked).toEqual([`relocate ${MANGA.id}`]);
      await expect(
        page.getByRole("heading", { level: 1, name: /^Found / }),
      ).toBeFocused();
    });

    test("keeps each other platform's own fix for a folder that isn't there", async ({
      page,
      platform: chosen,
    }) => {
      const platform = chosen ?? "linux";
      test.skip(platform === "android", "Android names the cause");
      state.missing = [missingAs({ kind: "missing" })];
      await openReady(page, "Manga couldn’t be read");

      await expect(alerts(page)).toHaveCount(1);
      await expect(alerts(page)).toContainText("How to fix it");
      await expect(alerts(page)).toContainText(FIXES[platform]);
      await expect(alerts(page).getByRole("button")).toHaveCount(0);
    });

    test("says a drive is out", async ({ page, platform: chosen }) => {
      const platform = chosen ?? "linux";
      state.missing = [missingAs({ kind: "driveDisconnected" })];
      await openReady(page, "Manga couldn’t be read");

      await expect(alerts(page)).toHaveCount(1);
      if (platform === "linux") {
        await expect(alerts(page)).toContainText(FIXES.linux);
        return;
      }
      await expect(alerts(page)).toContainText(
        "The drive with Manga isn’t connected",
      );
      await expect(alerts(page)).toContainText(
        "Connect it to see its series again.",
      );
      await expect(alerts(page).getByRole("button")).toHaveText([
        "Find the folder",
      ]);
    });

    test("says Android took access away, and chooses the folder again", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "only Android takes access away");
      state.missing = [missingAs({ kind: "lostAccess" })];
      await openReady(page, "Manga couldn’t be read");

      await expect(alerts(page)).toContainText("Omnileaf can’t open Manga");
      await expect(alerts(page)).toContainText(
        "Android took away access to this folder.",
      );
      await expect(alerts(page).getByRole("button")).toHaveText([
        "Choose it again",
      ]);

      await alerts(page).getByRole("button").click();

      await expect(alerts(page)).toHaveCount(0);
      expect(state.asked).toEqual([`relocate ${MANGA.id}`]);
    });

    test("says a folder looks empty, on its row too, and offers only what works here", async ({
      page,
      platform: chosen,
    }) => {
      const platform = chosen ?? "linux";
      state.missing = [missingAs({ kind: "looksEmpty" })];
      await openReady(page, "Manga couldn’t be read");

      await expect(alerts(page)).toContainText("Manga looks empty");
      await expect(folderRow(page, "Manga")).toContainText("Looks empty");
      await expect(folderRow(page, "Manga")).not.toContainText(
        /Couldn’t be read|Not available/,
      );
      await expect(alerts(page).getByRole("button")).toHaveText(
        platform === "android"
          ? ["Show the folder", "Find the folder"]
          : platform === "ios"
            ? ["Find the folder"]
            : ["Find the folder", "Show in folder"],
      );
      if (platform === "ios") {
        return;
      }
      await alerts(page).getByRole("button", { name: /^Show/ }).click();
      await expect.poll(() => state.asked).toEqual([`show ${MANGA.id}`]);
    });

    test("asks to sign in to a share again, and reads the folder once signed in", async ({
      page,
      platform,
    }) => {
      test.skip(platform === "android", "an Android share is chosen again");
      state.missing = [missingAs({ kind: "needsSignIn", share: NAS_MANGA })];
      await openReady(page, "Manga couldn’t be read");
      await expect(alerts(page)).toContainText("Sign in to see Manga");

      await alerts(page).getByRole("button", { name: "Sign in" }).click();

      await expect(alerts(page)).toHaveCount(0);
      expect(state.asked).toEqual([
        `sign in ${MANGA.id}`,
        `rescan ${MANGA.id}`,
      ]);
    });

    test("asks to mount a share again, and tries again", async ({
      page,
      platform,
    }) => {
      test.skip(platform === "android", "an Android share is chosen again");
      state.missing = [missingAs({ kind: "needsMounting", share: NAS_MANGA })];
      await openReady(page, "Manga couldn’t be read");
      await expect(alerts(page)).toContainText("Mount Manga’s share again");

      await alerts(page).getByRole("button", { name: "Try again" }).click();

      await expect(alerts(page)).toHaveCount(0);
      expect(state.asked).toEqual([`rescan ${MANGA.id}`]);
    });

    test("says how to choose a share again before the picker opens, and gives the focus back", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "only Android shares are chosen again");
      state.missing = [
        missingAs({ kind: "shareUnreachable", share: NAS_MANGA }),
      ];
      await openReady(page, "Manga couldn’t be read");
      await expect(alerts(page)).toContainText(
        "It’s on the network share nas, which may want you to sign in again.",
      );
      const choose = page.getByRole("button", { name: "Choose it again" });

      await choose.click();
      const sheet = page.getByRole("dialog", { name: "Choose Manga again" });
      await sheet.getByRole("button", { name: "Not now" }).click();
      await expect(sheet).toHaveCount(0);
      await expect(choose).toBeFocused();
      expect(state.asked).toEqual([]);

      await choose.click();
      await sheet.getByRole("button", { name: "Continue" }).click();

      await expect(alerts(page)).toHaveCount(0);
      expect(state.asked).toEqual([`relocate ${MANGA.id}`]);
    });

    test("finds no fault in a folder that only waits to be read again, and reads it", async ({
      page,
    }) => {
      state.waiting = [MANGA.id];
      rescans.isHolding = true;
      await openReady(page, "You’re all set");

      await expect(
        page.getByText("Omnileaf is still finding books.", { exact: false }),
      ).toBeVisible();
      await expect(alerts(page)).toHaveCount(0);
      await expect(folderRow(page, "Manga")).toBeVisible();
      await expect(folderRow(page, "Manga")).not.toContainText(
        /Couldn’t be read|Not available/,
      );
      expect(state.asked).toEqual([`rescan ${MANGA.id}`]);

      releaseEvery(rescans);

      await expect(
        page.getByRole("heading", { level: 1, name: /^Found 6 series/ }),
      ).toBeVisible();
    });

    test("shows a card for each folder when two have different causes", async ({
      page,
      platform: chosen,
    }) => {
      const platform = chosen ?? "linux";
      state.folders = [HOME, { ...COMICS, isAvailable: false }, MANGA];
      state.missing = [
        missingAs({ kind: "missing" }, COMICS),
        missingAs({ kind: "looksEmpty" }),
      ];
      await openReady(page, "2 folders couldn’t be read");

      await expect(
        page.getByText(
          "Nothing in them changed. The rest of your library is ready.",
        ),
      ).toBeVisible();
      await expect(alerts(page)).toHaveCount(2);
      await expect(alerts(page).nth(0)).toContainText(
        platform === "android" ? "Comics isn’t there" : FIXES[platform],
      );
      await expect(alerts(page).nth(1)).toContainText("Manga looks empty");
    });

    test("names no cause when it can't tell one", async ({
      page,
      platform: chosen,
    }) => {
      const platform = chosen ?? "linux";
      state.failsToTell = true;
      await openReady(page, "Manga couldn’t be read");

      if (platform === "android") {
        await expect(alerts(page)).toHaveCount(0);
      } else {
        await expect(alerts(page)).toContainText(FIXES[platform]);
      }
    });

    test("fits a 320px wide phone at 200% text", async ({ page, platform }) => {
      test.skip(platform === undefined, "phones only");
      state.folders = [HOME, { ...COMICS, isAvailable: false }, MANGA];
      state.missing = [
        missingAs({ kind: "driveDisconnected" }, COMICS),
        missingAs({ kind: "looksEmpty" }),
      ];
      await page.setViewportSize({ width: 320, height: 640 });
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await openReady(page, "2 folders couldn’t be read");

      expect(await sidewaysOverflow(page)).toEqual([]);
      for (const alert of await alerts(page).all()) {
        const edge = await boxOf(alert);
        for (const button of await alert.getByRole("button").all()) {
          const box = await boxOf(button);
          expect(box.x).toBeGreaterThanOrEqual(edge.x);
          expect(box.x + box.width).toBeLessThanOrEqual(edge.x + edge.width);
        }
      }
      const open = page.getByRole("button", { name: "Open my library" });
      await open.scrollIntoViewIfNeeded();
      await expect(open).toBeInViewport({ ratio: 1 });
    });

    for (const theme of ["light", "dark"] as const) {
      test(`has no accessibility violations in the ${theme} theme`, async ({
        page,
      }) => {
        state.missing = [missingAs({ kind: "looksEmpty" })];
        await page.emulateMedia({ colorScheme: theme });
        await openReady(page, "Manga couldn’t be read");
        await expect(alerts(page)).toContainText("Manga looks empty");

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);
