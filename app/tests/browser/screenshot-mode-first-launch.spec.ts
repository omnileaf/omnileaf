import type { HomeArrival, Platform } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import { goToStep } from "./first-launch-steps.ts";
import {
  expectNothingReal,
  SCREENSHOT_MODE_SHORTCUT,
  turnOnScreenshotMode,
} from "./screenshot-mode-names.ts";
import { sampleLibraryOn, settleOnceAnswered } from "./screens.ts";

const HOME = {
  id: "1",
  kind: "home",
  name: "Sample Home Archive",
  location: "/media/Sample Home Archive",
  isAvailable: true,
} as const;
const LINKED = {
  id: "2",
  kind: "linked",
  name: "Sample Broken Shelf",
  location: "/media/Sample Broken Shelf",
  isAvailable: false,
} as const;
const CHOSEN = "/media/Sample Restored Library";
const FIRST_LAUNCH = "/first-launch";
const PRIVATE_NAMES = [
  /Sample Home Archive/,
  /Sample Broken Shelf/,
  /Sample Restored Library/,
];
const HOME_CARD = { name: "Home folder" };
const HOME_STEP = 1;
const READY_STEP = 4;

function launchingOn(platform: Platform): FakeBackend {
  return {
    ...sampleLibraryOn(platform, { launch: "first" }),
    libraryFolders: () => ({ folders: [HOME, LINKED], next: null }),
    missingLibraryFolders: () => [
      {
        folder: LINKED,
        problem: { kind: "looksEmpty" },
        hiddenSeries: null,
        isShownAnyway: false,
      },
    ],
  };
}

function firstLaunchOn(platform: Platform): void {
  test.use({ backend: launchingOn(platform) });

  test("first launch masks the Home step's folder path", async ({ page }) => {
    await goToStep(page, HOME_STEP);
    await expect(page).toHaveURL(FIRST_LAUNCH);
    const home = page.getByRole("region", HOME_CARD);
    await expect(home).toContainText(HOME.location);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(home).toContainText(/Folder \d+/);
    await expectNothingReal(page, "the Home step", PRIVATE_NAMES);
  });

  test.describe("with a library found by the chooser", () => {
    test.use({
      backend: {
        ...launchingOn(platform),
        chooseHomeFolder: () => ({
          location: CHOSEN,
          choice: {
            kind: "found",
            library: { books: 3, series: 2, lastBackupAtMs: null },
          },
        }),
      },
    });

    test("first launch masks the Found Library step's chosen path", async ({
      page,
    }) => {
      await goToStep(page, HOME_STEP);
      await page
        .getByRole("region", HOME_CARD)
        .getByRole("button", {
          name: platform === "android" ? HOME_CARD.name : "Change",
          exact: true,
        })
        .click();
      await expect(
        page.getByRole("heading", { name: "A library is already here" }),
      ).toBeVisible();
      await expect(page.getByText(CHOSEN, { exact: true })).toBeVisible();

      await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

      await expect(page.getByRole("region", HOME_CARD)).toContainText(
        /Folder \d+/,
      );
      await expectNothingReal(page, "the Found Library step", PRIVATE_NAMES);
    });
  });

  test.describe("with a library already in the home folder", () => {
    test.use({
      backend: {
        ...launchingOn(platform),
        foundLibrary: () => ({ books: 3, series: 2, lastBackupAtMs: null }),
      },
    });

    test("first launch masks the Found Library step's existing path", async ({
      page,
    }) => {
      await turnOnScreenshotMode(page);
      await goToStep(page, HOME_STEP);
      await expect(
        page.getByRole("heading", { name: "A library is already here" }),
      ).toBeVisible();

      await expect(page.getByRole("region", HOME_CARD)).toContainText(
        /Folder \d+/,
      );
      await expectNothingReal(
        page,
        "the Found Library step with an existing home",
        PRIVATE_NAMES,
      );
    });
  });

  test("first launch masks the unreadable linked folder on the Ready step", async ({
    page,
  }) => {
    await goToStep(page, READY_STEP);
    const heading = page.getByRole("heading", { level: 1 });
    const card = page.getByRole("main").getByRole("alert");
    await expect(heading).toContainText(LINKED.name);
    await expect(card).toContainText(LINKED.name);

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

    await expect(heading).toContainText(/Folder \d+/);
    await expect(card).toContainText(/Folder \d+/);
    await expectNothingReal(page, "the Ready step", PRIVATE_NAMES);
  });

  for (const arrival of [
    "moved",
    "moveFailed",
  ] as const satisfies readonly HomeArrival[]) {
    test.describe(`reopening first launch after a ${arrival === "moved" ? "successful" : "failed"} move`, () => {
      test.use({
        backend: { ...launchingOn(platform), homeArrival: () => arrival },
      });

      test("masks the home arrival notice when Screenshot mode is already on", async ({
        page,
      }) => {
        await turnOnScreenshotMode(page);
        await page.goto(FIRST_LAUNCH);
        await expect(page).toHaveURL(FIRST_LAUNCH);
        const notifications = page.getByRole("region", {
          name: "Notifications F6",
        });
        await expect(
          notifications.getByText(
            arrival === "moved"
              ? "Your library moved"
              : "Couldn’t move your library",
            { exact: true },
          ),
        ).toBeVisible();

        await expect(notifications).toContainText(/Folder \d+/);
        await expectNothingReal(page, "the home arrival notice", PRIVATE_NAMES);
      });
    });
  }
}

test.describe("Screenshot mode on first launch", () => {
  firstLaunchOn("linux");
});

test.describe(
  "Screenshot mode on Android first launch",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "the Android setup screens");
    });
    firstLaunchOn("android");
  },
);

test.describe("with a delayed home folder listing after a move", () => {
  const asked = Promise.withResolvers<undefined>();
  const folders = Promise.withResolvers<{
    folders: (typeof HOME)[];
    next: null;
  }>();
  test.use({
    backend: {
      ...sampleLibraryOn("linux"),
      homeArrival: () => "moved",
      libraryFolders: () => {
        asked.resolve(undefined);
        return folders.promise;
      },
    },
  });

  test("masks the home arrival notice when the list answers after activation", async ({
    page,
  }) => {
    await page.goto("/");
    await asked.promise;
    const notifications = page.getByRole("region", {
      name: "Notifications F6",
    });

    await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);
    folders.resolve({ folders: [HOME], next: null });
    await settleOnceAnswered(page);

    await expect(
      notifications.getByText("Your library moved", { exact: true }),
    ).toBeVisible();
    await expect(notifications).toContainText(/Folder \d+/);
    await expectNothingReal(
      page,
      "the delayed home arrival notice",
      PRIVATE_NAMES,
    );
  });
});
