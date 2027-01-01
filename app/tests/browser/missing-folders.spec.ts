import type { Locator, Page } from "@playwright/test";

import type {
  FolderProblem,
  SignInOutcome,
} from "../../src/lib/ipc/bindings.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  framesPassed,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  rescanning,
  settle,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";
import { devToolsFinger } from "./touch-finger.ts";

const LIBRARY = sampleSeries(12);
const FOLDER_ID = "5a4d1e00-0000-4000-8002-000000000002";
const POINTER_ACTION_HEIGHT = 24;
const ANDROID_ACTION_HEIGHT = 40;
const ACTION_EDGE_SHARE = 45;
const NAS_MANGA = { server: "nas", name: "nas/manga" };
const GVFS_MANGA = "/run/user/1000/gvfs/smb-share:server=nas,share=manga";

type WireMissingFolder = Awaited<
  ReturnType<FakeBackend["missingLibraryFolders"]>
>[number];

let missing: WireMissingFolder[] = [];
let asked: string[] = [];
const reads: HeldReads = { isHolding: false, waiting: [] };

function missingFolder(
  problem: FolderProblem,
  name: string,
  location: string,
): WireMissingFolder {
  return {
    folder: {
      id: FOLDER_ID,
      kind: "linked",
      name,
      location,
      isAvailable: false,
    },
    problem,
    hiddenSeries: 41,
    isShownAnyway: false,
  };
}

function backendMissing(folder: WireMissingFolder): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    librarySeries: pagedSeries(() => LIBRARY),
    librarySeriesCount: () => LIBRARY.length,
    missingLibraryFolders: () => missing,
    libraryHiddenSeriesCount: () =>
      missing.some((one) => !one.isShownAnyway) ? 41 : 0,
    showMissingLibraryFolder: (id, isShown) => {
      asked.push(`show ${id} ${String(isShown)}`);
      missing = missing.map((one) => ({ ...one, isShownAnyway: isShown }));
      return null;
    },
    relocateLibraryFolder: (id) => {
      asked.push(`relocate ${id}`);
      missing = [];
      return null;
    },
    rescanLibraryFolder: rescanning((id) => {
      asked.push(`rescan ${id}`);
      return {
        id,
        name: folder.folder.name,
        outcome: { kind: "unreachable" },
      };
    }),
    removeLibraryFolder: (id) => {
      asked.push(`remove ${id}`);
      missing = [];
      return null;
    },
    libraryFolderBookCount: () => 41,
  };
}

function notice(page: Page, title: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(title, { exact: true }) })
    .or(
      page
        .getByRole("status")
        .filter({ has: page.getByText(title, { exact: true }) }),
    );
}

/** Waits for the Library itself first, as a cold browser can take seconds to start the app once its page has loaded. */
async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("heading", { level: 1, name: "Library" }).waitFor();
}

async function findTheFolder(page: Page): Promise<Locator> {
  await openLibrary(page);
  const missingNotice = notice(page, "Comics isn’t there");
  await settle(missingNotice);
  return missingNotice.getByRole("button", { name: "Find the folder" });
}

function actionEdgeColour(page: Page): Promise<string> {
  return page.evaluate((share) => {
    const probe = document.createElement("span");
    probe.style.color = `color-mix(in oklab, var(--warning-foreground) ${String(share)}%, transparent)`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, ACTION_EDGE_SHARE);
}

test.describe("with a folder that isn't there", () => {
  const folder = missingFolder({ kind: "missing" }, "Comics", "/media/Comics");
  test.use({ backend: backendMissing(folder) });
  test.beforeEach(() => {
    missing = [folder];
    asked = [];
  });

  test("says it isn't there, how many series it hides and that progress is safe", async ({
    page,
  }) => {
    await openLibrary(page);

    await expect(notice(page, "Comics isn’t there")).toContainText(
      "Its folder or drive may be disconnected. 41 series are hidden until it’s back. Your reading progress is safe.",
    );
    await expect(page.getByText("41 hidden")).toBeVisible();
  });

  test("shows the hidden series on asking, and the notice goes", async ({
    page,
  }) => {
    await openLibrary(page);

    await notice(page, "Comics isn’t there")
      .getByRole("button", { name: "Show them anyway" })
      .click();

    await expect(notice(page, "Comics isn’t there")).toHaveCount(0);
    expect(asked).toEqual([`show ${FOLDER_ID} true`]);
  });

  test("finds the folder where it went", async ({ page }) => {
    await openLibrary(page);

    await notice(page, "Comics isn’t there")
      .getByRole("button", { name: "Find the folder" })
      .click();

    await expect(notice(page, "Comics isn’t there")).toHaveCount(0);
    expect(asked).toEqual([`relocate ${FOLDER_ID}`]);
  });

  test("draws Find the folder as a 24px pill in 12px medium type on a desktop", async ({
    page,
  }) => {
    const find = await findTheFolder(page);

    const height = (await boxOf(find)).height;

    expect(height).toBe(POINTER_ACTION_HEIGHT);
    await expect(find).toHaveCSS("border-top-left-radius", "9999px");
    await expect(find).toHaveCSS("font-size", "12px");
    await expect(find).toHaveCSS("font-weight", "500");
  });

  for (const theme of ["light", "dark"] as const) {
    test(`edges Find the folder in the warning ink at 45% in the ${theme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      const find = await findTheFolder(page);

      const edge = await actionEdgeColour(page);

      await expect(find).toHaveCSS("border-top-color", edge);
    });
  }

  test.describe("on an Android phone", () => {
    testOnlyInItsWebview("android");
    test.use({
      backend: {
        ...backendMissing(folder),
        appInfo: onPlatform("android").backend.appInfo,
      },
    });

    test("draws Find the folder as the snackbar's 40px text action", async ({
      page,
    }) => {
      test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "phones only");
      const find = await findTheFolder(page);

      const height = (await boxOf(find)).height;

      expect(height).toBe(ANDROID_ACTION_HEIGHT);
      await expect(find).toHaveCSS("font-size", "14px");
      await expect(find).toHaveCSS("font-weight", "500");
    });

    test("lists Show them anyway before Find the folder, then Find the folder before Hide them again once shown", async ({
      page,
    }) => {
      test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "phones only");
      await openLibrary(page);
      const card = notice(page, "Comics isn’t there");
      await settle(card);

      const first = card.getByRole("button", { name: "Show them anyway" });
      const find = card.getByRole("button", { name: "Find the folder" });
      expect((await boxOf(first)).x).toBeLessThan((await boxOf(find)).x);

      await first.click();

      const hide = card.getByRole("button", { name: "Hide them again" });
      await expect(hide).toBeVisible();
      expect((await boxOf(find)).x).toBeLessThan((await boxOf(hide)).x);
    });
  });

  test("stays dismissed while the app stays open", async ({ page }) => {
    await openLibrary(page);
    await notice(page, "Comics isn’t there")
      .getByRole("button", { name: "Dismiss" })
      .click();

    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "History" })
      .click();
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Library" })
      .click();

    await expect(page.getByRole("heading", { name: "Library" })).toBeVisible();
    await expect(notice(page, "Comics isn’t there")).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${theme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await openLibrary(page);
      await expect(notice(page, "Comics isn’t there")).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("with a drive that isn't connected", () => {
  const folder = missingFolder(
    { kind: "driveDisconnected" },
    "Comics",
    "/Volumes/Archive/Comics",
  );
  test.use({ backend: backendMissing(folder) });
  test.beforeEach(() => {
    missing = [folder];
    asked = [];
  });

  test("says the drive isn't connected", async ({ page }) => {
    await openLibrary(page);

    await expect(
      notice(page, "The drive with Comics isn’t connected"),
    ).toContainText(
      "Connect it to see its 41 series again. Your reading progress is safe.",
    );
  });

  test.describe("once Android says otherwise", () => {
    testOnlyInItsWebview("android");
    test.use({
      backend: {
        ...backendMissing(folder),
        appInfo: onPlatform("android").backend.appInfo,
      },
    });

    test("changes the notice's words when the library changes, and takes it away once the folder is there", async ({
      page,
    }) => {
      await openLibrary(page);
      await expect(
        notice(page, "The drive with Comics isn’t connected"),
      ).toBeVisible();

      missing = [{ ...folder, problem: { kind: "lostAccess" } }];
      await emitFakeEvent(page, "library-changed");
      const lost = notice(page, "Omnileaf can’t open Comics");
      await expect(
        lost.getByRole("button", { name: "Choose it again" }),
      ).toBeVisible();
      await expect(
        notice(page, "The drive with Comics isn’t connected"),
      ).toHaveCount(0);

      missing = [];
      await emitFakeEvent(page, "library-changed");
      await expect(lost).toHaveCount(0);
    });
  });
});

test.describe("with an answer about the folders that comes late", () => {
  const folder = missingFolder({ kind: "missing" }, "Comics", "/media/Comics");
  test.use({
    backend: {
      ...backendMissing(folder),
      missingLibraryFolders: async () => {
        const answer = missing;
        await answerOnceReleased(reads);
        return answer;
      },
    },
  });

  test.beforeEach(() => {
    missing = [folder];
    reads.isHolding = true;
    reads.waiting.length = 0;
  });

  test("says nothing about a folder on the page a person has gone to since", async ({
    page,
  }) => {
    await openLibrary(page);
    await expect.poll(() => reads.waiting.length).toBeGreaterThan(1);
    await page.getByRole("link", { name: "Settings" }).first().click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Library" }),
    ).toHaveCount(0);

    releaseEvery(reads);
    await framesPassed(page);

    await expect(notice(page, "Comics isn’t there")).toHaveCount(0);
  });

  test("tells what an older answer says while a newer one is on its way", async ({
    page,
  }) => {
    await openLibrary(page);
    await expect.poll(() => reads.waiting.length).toBeGreaterThan(1);
    const older = reads.waiting.splice(0);
    missing = [];
    await emitFakeEvent(page, "library-changed");
    await expect.poll(() => reads.waiting.length).toBeGreaterThan(1);

    for (const answer of older) {
      answer.resolve(undefined);
    }
    await expect(notice(page, "Comics isn’t there")).toBeVisible();
    releaseEvery(reads);

    await expect(notice(page, "Comics isn’t there")).toHaveCount(0);
  });

  test("keeps to the newer answer when an older one comes after it", async ({
    page,
  }) => {
    await openLibrary(page);
    await expect.poll(() => reads.waiting.length).toBeGreaterThan(1);

    missing = [];
    reads.isHolding = false;
    await emitFakeEvent(page, "library-changed");
    await framesPassed(page);
    releaseEvery(reads);
    await framesPassed(page);

    await expect(notice(page, "Comics isn’t there")).toHaveCount(0);
  });
});

test.describe("with an Android folder Omnileaf lost access to", () => {
  const folder = missingFolder(
    { kind: "lostAccess" },
    "Manga",
    "Internal storage › Manga",
  );
  test.use({ backend: backendMissing(folder) });
  test.beforeEach(() => {
    missing = [folder];
    asked = [];
  });

  test("offers to choose it again", async ({ page }) => {
    await openLibrary(page);
    const lost = notice(page, "Omnileaf can’t open Manga");
    await expect(lost).toContainText(
      "Android took away access to this folder. Your reading progress is safe.",
    );

    await lost.getByRole("button", { name: "Choose it again" }).click();

    expect(asked).toEqual([`relocate ${FOLDER_ID}`]);
  });

  test("unlinks it once confirmed", async ({ page }) => {
    await openLibrary(page);

    await notice(page, "Omnileaf can’t open Manga")
      .getByRole("button", { name: "Unlink it" })
      .click();
    const question = page.getByRole("alertdialog");
    await settle(question);
    await question.getByRole("button", { name: "Remove folder" }).click();

    await expect(notice(page, "Omnileaf can’t open Manga")).toHaveCount(0);
    expect(asked).toEqual([`remove ${FOLDER_ID}`]);
  });
});

test.describe("with a network share that wants a sign-in", () => {
  const folder = missingFolder(
    { kind: "needsSignIn", share: NAS_MANGA },
    "Manga",
    GVFS_MANGA,
  );
  let signIn: SignInOutcome = "cancelled";
  test.use({
    backend: {
      ...backendMissing(folder),
      signInToLibraryFolder: (id) => {
        asked.push(`sign in ${id}`);
        if (signIn === "signedIn") {
          missing = [];
        }
        return signIn;
      },
    },
  });
  test.beforeEach(() => {
    missing = [folder];
    asked = [];
  });

  test("asks to sign in to the share it names", async ({ page }) => {
    await openLibrary(page);

    await expect(notice(page, "Sign in to see Manga")).toContainText(
      "The network share nas/manga wants you to sign in again. Your reading progress is safe.",
    );
  });

  test("says the share is back once signed in, and checks it for changes", async ({
    page,
  }) => {
    signIn = "signedIn";
    await openLibrary(page);

    await notice(page, "Sign in to see Manga")
      .getByRole("button", { name: "Sign in" })
      .click();

    await expect(notice(page, "Manga is back")).toContainText(
      "nas/manga is reachable again. Checking it for changes…",
    );
    await expect(notice(page, "Sign in to see Manga")).toHaveCount(0);
    expect(asked).toEqual([`sign in ${FOLDER_ID}`, `rescan ${FOLDER_ID}`]);
  });

  test("changes nothing when the sign-in is cancelled", async ({ page }) => {
    signIn = "cancelled";
    await openLibrary(page);
    const share = notice(page, "Sign in to see Manga");

    await share.getByRole("button", { name: "Sign in" }).click();

    await expect.poll(() => asked).toEqual([`sign in ${FOLDER_ID}`]);
    await expect(share.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(notice(page, "Manga is back")).toHaveCount(0);
  });

  test("says it still couldn't sign in, and offers to sign in again", async ({
    page,
  }) => {
    signIn = "failed";
    await openLibrary(page);

    await notice(page, "Sign in to see Manga")
      .getByRole("button", { name: "Sign in" })
      .click();
    const failed = notice(page, "Couldn’t sign in to Manga");
    await expect(failed).toContainText(
      "nas/manga still won’t let Omnileaf in. Check the name and password in the system’s sign-in, or that the server is on. Your reading progress is safe.",
    );
    await failed.getByRole("button", { name: "Sign in again" }).click();

    await expect
      .poll(() => asked)
      .toEqual([`sign in ${FOLDER_ID}`, `sign in ${FOLDER_ID}`]);
    await expect(notice(page, "Sign in to see Manga")).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no accessibility violations once sign-in fails in the ${theme} theme`, async ({
      page,
    }) => {
      signIn = "failed";
      await page.emulateMedia({ colorScheme: theme });
      await openLibrary(page);
      await notice(page, "Sign in to see Manga")
        .getByRole("button", { name: "Sign in" })
        .click();
      await expect(notice(page, "Couldn’t sign in to Manga")).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("with a network share the system mounts", () => {
  const folder = missingFolder(
    { kind: "needsMounting", share: NAS_MANGA },
    "Manga",
    "/mnt/manga",
  );
  test.use({ backend: backendMissing(folder) });
  test.beforeEach(() => {
    missing = [folder];
    asked = [];
  });

  test("says to mount it again, then reads it again on Try again", async ({
    page,
  }) => {
    await openLibrary(page);
    const share = notice(page, "Mount Manga’s share again");
    await expect(share).toContainText(
      "nas/manga is mounted by your system. Mount it again, then choose Try again. Your reading progress is safe.",
    );

    await share.getByRole("button", { name: "Try again" }).click();

    await expect.poll(() => asked).toEqual([`rescan ${FOLDER_ID}`]);
  });

  test("offers no sign-in", async ({ page }) => {
    await openLibrary(page);

    await expect(
      notice(page, "Mount Manga’s share again").getByRole("button", {
        name: "Sign in",
      }),
    ).toHaveCount(0);
  });
});

function relocatedTo(
  folder: WireMissingFolder,
  outcome: "rescanned" | "unreachable",
): FakeBackend["relocateLibraryFolder"] {
  return (id) => {
    asked.push(`relocate ${id}`);
    if (outcome === "rescanned") {
      missing = [];
    }
    return {
      id,
      name: folder.folder.name,
      outcome:
        outcome === "rescanned"
          ? {
              kind: "rescanned",
              added: 0,
              updated: 0,
              moved: 0,
              removed: 0,
              unreadableBooks: 0,
              unsupportedBooks: 0,
              unreadableFolders: 0,
            }
          : { kind: "unreachable" },
    };
  };
}

test.describe("with an Android folder on a network share", () => {
  const folder = missingFolder(
    { kind: "shareUnreachable", share: NAS_MANGA },
    "Manga",
    "nas › Manga",
  );
  let relocated: "rescanned" | "unreachable" = "rescanned";
  test.use({
    backend: {
      ...backendMissing(folder),
      appInfo: () => fakeAppInfo("android"),
      relocateLibraryFolder: (id) => relocatedTo(folder, relocated)(id),
    },
  });
  test.beforeEach(() => {
    missing = [folder];
    asked = [];
  });

  test("says it's on the share", async ({ page }) => {
    await openLibrary(page);

    await expect(notice(page, "Omnileaf can’t open Manga")).toContainText(
      "It’s on the network share nas, which may want you to sign in again. Your reading progress is safe.",
    );
  });

  test("says what comes next before Android's folder picker opens", async ({
    page,
  }) => {
    await openLibrary(page);

    await notice(page, "Omnileaf can’t open Manga")
      .getByRole("button", { name: "Choose it again" })
      .click();
    const sheet = page.getByRole("dialog", { name: "Choose Manga again" });

    await expect(sheet).toContainText("Android’s folder picker opens next.");
    await expect(sheet.getByRole("listitem")).toHaveText([
      "1 If your network app asks, sign in to nas there.",
      "2 Open nas, then the manga folder.",
      "3 Tap Use this folder.",
    ]);
    expect(asked).toEqual([]);
  });

  test.describe("drawn as Android's sheet", () => {
    async function openSheet(
      page: Page,
      textSize: "default" | "large" = "default",
    ): Promise<Locator> {
      test.skip(
        viewportOf(page).width >= MEDIUM_MIN_WIDTH,
        "the bottom sheet is the phone's",
      );
      await openLibrary(page);
      if (textSize === "large") {
        await page.addStyleTag({
          content: ":root { --text-scale: 2 !important; }",
        });
      }
      await notice(page, "Omnileaf can’t open Manga")
        .getByRole("button", { name: "Choose it again" })
        .click();
      const sheet = page.getByRole("dialog", { name: "Choose Manga again" });
      await expect(sheet).toBeVisible();
      await settle(sheet);
      return sheet;
    }

    test("hides the originating notice behind the sheet and restores its action on cancel", async ({
      page,
    }) => {
      test.skip(
        viewportOf(page).width >= MEDIUM_MIN_WIDTH,
        "the bottom sheet is the phone's",
      );
      const other = missingFolder(
        { kind: "missing" },
        "Comics",
        "/media/Comics",
      );
      missing = [
        folder,
        {
          ...other,
          folder: {
            ...other.folder,
            id: "5a4d1e00-0000-4000-8002-000000000003",
          },
        },
      ];
      await openLibrary(page);
      const card = page.locator("[data-slot=alert]").filter({
        hasText: "Omnileaf can’t open Manga",
      });
      const choose = card.getByRole("button", { name: "Choose it again" });
      await choose.focus();
      await choose.press("Enter");

      const sheet = page.getByRole("dialog", { name: "Choose Manga again" });
      await expect(sheet).toBeVisible();
      await expect(card).toBeHidden();
      await expect(
        page
          .locator("[data-slot=alert]")
          .filter({ hasText: "Comics isn’t there" }),
      ).toBeVisible();

      await sheet.getByRole("button", { name: "Not now" }).click();

      await expect(sheet).toBeHidden();
      await expect(card).toBeVisible();
      await expect(choose).toBeFocused();
      expect(asked).toEqual([]);
    });

    for (const action of ["Continue", "Not now"] as const) {
      test(`keeps ${action} tappable on a short phone at 200% text`, async ({
        page,
        hasTouch,
      }) => {
        test.skip(!hasTouch, "a phone has a touch screen");
        await page.setViewportSize({ width: 320, height: 460 });
        const sheet = await openSheet(page, "large");

        const button = sheet.getByRole("button", { name: action });
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = await boxOf(button);
        await page.touchscreen.tap(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );

        await expect(sheet).toBeHidden();
        expect(asked).toEqual(
          action === "Continue" ? [`relocate ${FOLDER_ID}`] : [],
        );
      });
    }

    test("dismisses the picker when swiping down from the title at normal text size", async ({
      page,
      browserName,
      hasTouch,
    }) => {
      test.skip(!hasTouch, "a phone has a touch screen");
      test.skip(browserName !== "chromium", "trusted touch swipe requires CDP");
      await page.setViewportSize({ width: 390, height: 844 });
      const sheet = await openSheet(page);
      const title = await boxOf(sheet.getByRole("heading"));

      const finger = await devToolsFinger(
        page,
        { x: title.x + title.width / 2, y: title.y + title.height / 2 },
        { steps: 8 },
      );
      await finger.to(0, 180);
      await finger.release();

      await expect(sheet).toBeHidden();
      await expect(
        notice(page, "Omnileaf can’t open Manga").getByRole("button", {
          name: "Choose it again",
        }),
      ).toBeFocused();
      expect(asked).toEqual([]);
    });

    test("scrolls the picker instructions by touch without moving the actions", async ({
      page,
      browserName,
      hasTouch,
    }) => {
      test.skip(!hasTouch, "a phone has a touch screen");
      test.skip(browserName !== "chromium", "trusted touch swipe requires CDP");
      await page.setViewportSize({ width: 390, height: 844 });
      const sheet = await openSheet(page);
      await page.setViewportSize({ width: 320, height: 460 });
      const textScale = await page.addStyleTag({
        content: ":root { --text-scale: 2 !important; }",
      });
      const instructions = sheet.getByRole("region", {
        name: "Choose Manga again",
      });
      await expect(instructions).toHaveCSS("touch-action", "pan-y");

      const title = sheet.getByRole("heading");
      const go = sheet.getByRole("button", { name: "Continue" });
      const titleY = (await boxOf(title)).y;
      const footerY = (await boxOf(go)).y;
      const finger = await devToolsFinger(
        page,
        { x: 160, y: footerY - 24 },
        { steps: 8 },
      );
      await finger.to(0, -120);
      await finger.release();

      await expect
        .poll(async () => (await boxOf(title)).y)
        .toBeLessThan(titleY - 40);
      expect((await boxOf(go)).y).toBe(footerY);

      await textScale.evaluate((style) => {
        style.parentNode?.removeChild(style);
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(instructions).toHaveCSS("touch-action", "none");
    });

    test("sets the title at title large with no badge and the lead under it at 14px", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const title = sheet.getByRole("heading", { name: "Choose Manga again" });
      const lead = sheet.getByText("Android’s folder picker opens next.");

      await expect(title).toHaveCSS("font-size", "22px");
      await expect(title).toHaveCSS("line-height", "28px");
      await expect(title).toHaveCSS("font-weight", "400");
      expect((await boxOf(title)).x - (await boxOf(sheet)).x).toBeCloseTo(
        16,
        0,
      );
      await expect(lead).toHaveCSS("font-size", "14px");
      await expect(lead).toHaveCSS("line-height", "20px");
    });

    test("numbers the steps in 24px soft-accent circles beside 16px text", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const first = sheet.getByRole("listitem").first();
      const number = first.locator("span").first();
      const words = first.locator("span").nth(1);

      const box = await boxOf(number);

      expect(box.width).toBeCloseTo(24, 0);
      expect(box.height).toBeCloseTo(24, 0);
      expect(box.x - (await boxOf(sheet)).x).toBeCloseTo(16, 0);
      await expect(words).toHaveCSS("font-size", "16px");
      await expect(words).toHaveCSS("line-height", "24px");
    });

    test("stacks Continue and Not now as two 56px full-width buttons 8px apart, 16px from the foot", async ({
      page,
    }) => {
      const sheet = await openSheet(page);
      const sheetBox = await boxOf(sheet);
      const go = await boxOf(sheet.getByRole("button", { name: "Continue" }));
      const not = await boxOf(sheet.getByRole("button", { name: "Not now" }));

      expect(go.height).toBeCloseTo(56, 0);
      expect(not.height).toBeCloseTo(56, 0);
      expect(go.x - sheetBox.x).toBeCloseTo(16, 0);
      expect(go.width).toBeCloseTo(sheetBox.width - 32, 0);
      expect(not.y - (go.y + go.height)).toBeCloseTo(8, 0);
      expect(sheetBox.y + sheetBox.height - (not.y + not.height)).toBeCloseTo(
        16,
        0,
      );
    });
  });

  test("says the folder is back once chosen again", async ({ page }) => {
    relocated = "rescanned";
    await openLibrary(page);
    await notice(page, "Omnileaf can’t open Manga")
      .getByRole("button", { name: "Choose it again" })
      .click();

    await page
      .getByRole("dialog", { name: "Choose Manga again" })
      .getByRole("button", { name: "Continue" })
      .click();

    await expect(notice(page, "Manga is back")).toContainText(
      "nas/manga is reachable again. Checking it for changes…",
    );
    await expect(notice(page, "Omnileaf can’t open Manga")).toHaveCount(0);
    expect(asked).toEqual([`relocate ${FOLDER_ID}`]);
  });

  test("says it still can't open the folder when the share stays unreachable", async ({
    page,
  }) => {
    relocated = "unreachable";
    await openLibrary(page);
    await notice(page, "Omnileaf can’t open Manga")
      .getByRole("button", { name: "Choose it again" })
      .click();

    await page
      .getByRole("dialog", { name: "Choose Manga again" })
      .getByRole("button", { name: "Continue" })
      .click();

    const failing = notice(page, "Omnileaf still can’t open Manga");
    await expect(failing).toContainText(
      "nas/manga isn’t reachable. Check that you’re signed in to nas, and that it’s on. Your reading progress is safe.",
    );
    await expect(
      failing.getByRole("button", { name: "Choose it again" }),
    ).toBeVisible();
    await expect(
      failing.getByRole("button", { name: "Unlink it" }),
    ).toBeVisible();
  });

  test("leaves the folder as it is on Not now", async ({ page }) => {
    await openLibrary(page);
    await notice(page, "Omnileaf can’t open Manga")
      .getByRole("button", { name: "Choose it again" })
      .click();

    await page
      .getByRole("dialog", { name: "Choose Manga again" })
      .getByRole("button", { name: "Not now" })
      .click();

    await expect(
      page.getByRole("dialog", { name: "Choose Manga again" }),
    ).toHaveCount(0);
    await expect(notice(page, "Omnileaf can’t open Manga")).toBeVisible();
    expect(asked).toEqual([]);
  });

  test("unlinks it once confirmed", async ({ page }) => {
    await openLibrary(page);

    await notice(page, "Omnileaf can’t open Manga")
      .getByRole("button", { name: "Unlink it" })
      .click();
    const question = page.getByRole("alertdialog");
    await settle(question);
    await question.getByRole("button", { name: "Remove folder" }).click();

    await expect(notice(page, "Omnileaf can’t open Manga")).toHaveCount(0);
    expect(asked).toEqual([`remove ${FOLDER_ID}`]);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${theme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await openLibrary(page);
      await expect(notice(page, "Omnileaf can’t open Manga")).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test(`has no accessibility violations before the picker in the ${theme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await openLibrary(page);
      await notice(page, "Omnileaf can’t open Manga")
        .getByRole("button", { name: "Choose it again" })
        .click();
      await expect(
        page.getByRole("dialog", { name: "Choose Manga again" }),
      ).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("with an iOS folder on a network share", () => {
  const folder = missingFolder(
    { kind: "shareUnreachable", share: NAS_MANGA },
    "Manga",
    "nas › Manga",
  );
  test.use({
    backend: {
      ...backendMissing(folder),
      appInfo: () => fakeAppInfo("ios"),
    },
  });
  test.beforeEach(() => {
    missing = [folder];
    asked = [];
  });

  test("says the Files picker opens next, where the server signs in", async ({
    page,
  }) => {
    await openLibrary(page);

    await notice(page, "Omnileaf can’t open Manga")
      .getByRole("button", { name: "Choose it again" })
      .click();
    const sheet = page.getByRole("dialog", { name: "Choose Manga again" });

    await expect(sheet).toContainText("The Files picker opens next.");
    await expect(sheet.getByRole("listitem")).toHaveText([
      "1 If Files asks, sign in to nas there.",
      "2 Open nas, then the manga folder.",
      "3 Tap Open.",
    ]);
  });
});

test.describe("unlinking a folder on an iPhone", { tag: "@native" }, () => {
  const folder = missingFolder(
    { kind: "lostAccess" },
    "Manga",
    "Internal storage › Manga",
  );
  test.use({ backend: backendMissing(folder) });
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "iOS's action sheet");
    missing = [folder];
    asked = [];
  });

  test("asks with an action sheet, Remove folder in red above Cancel", async ({
    page,
  }) => {
    await openLibrary(page);
    await notice(page, "Omnileaf can’t open Manga")
      .getByRole("button", { name: "Unlink it" })
      .click();
    const sheet = page.getByRole("alertdialog");
    await settle(sheet);

    const remove = await boxOf(
      sheet.getByRole("button", { name: "Remove folder" }),
    );
    const cancel = await boxOf(sheet.getByRole("button", { name: "Cancel" }));

    expect(remove.y).toBeLessThan(cancel.y);
    expect((await boxOf(sheet)).width).toBeCloseTo(300, 0);
    expect(viewportOf(page).height - (await boxOf(sheet)).y).toBeLessThan(
      viewportOf(page).height / 2,
    );
  });
});
