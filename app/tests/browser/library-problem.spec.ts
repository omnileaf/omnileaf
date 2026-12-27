import type {
  LibraryProblem,
  ProjectLink,
} from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";

const ANSWERED_WITHOUT_A_LIBRARY: ReadonlySet<string> = new Set([
  "appInfo",
  "appLockCovering",
  "followBackHistory",
  "homeArrival",
  "libraryProblem",
  "matchAndroidAppearance",
  "matchSystemBars",
  "offerInterfaceErrorReport",
  "offerSavedCrashReport",
  "openProjectLink",
  "openingPageShown",
  "playTouchFeedback",
  "rememberAppLockWords",
  "rememberBackupNoticeWords",
  "rememberedTheme",
  "systemAppLanguage",
  "systemClock",
  "wallpaperColours",
  "watchSystemBoldText",
  "watchSystemContrast",
  "watchSystemFontScale",
  "watchSystemReducedMotion",
]);

test.describe("with a library a newer Omnileaf wrote", () => {
  const opened: ProjectLink[] = [];
  const firstLaunchChecks = { count: 0 };

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      libraryProblem: () => "writtenByANewerVersion",
      firstLaunchFinished: () => {
        firstLaunchChecks.count += 1;
        return false;
      },
      openProjectLink: (link) => {
        opened.push(link);
        return null;
      },
    },
  });

  test.beforeEach(() => {
    opened.length = 0;
    firstLaunchChecks.count = 0;
  });

  test("explains why instead of opening the app", async ({ page }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "This library is from a newer Omnileaf",
      }),
    ).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    expect(firstLaunchChecks.count).toBe(0);
  });

  test("offers the latest release to open it again", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("button", { name: "Get the latest Omnileaf" }).click();

    await expect.poll(() => opened).toEqual(["latestRelease"]);
  });
});

test.describe("with a library that couldn't be opened", () => {
  test.use({
    backend: { ...DEFAULT_BACKEND, libraryProblem: () => "couldNotOpen" },
  });

  test("says so and offers to report it", async ({ page }) => {
    await page.goto("/settings/library");

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Your library couldn’t be opened",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Report a problem" }),
    ).toBeVisible();
  });
});

for (const platform of ["android", "linux"] as const) {
  test.describe(`on ${platform} while the library isn't open`, () => {
    const launch: { problem: LibraryProblem | null } = { problem: null };
    const asked: string[] = [];
    const reported: ProjectLink[] = [];
    const screenshotMode: boolean[] = [];

    /** Fails as Tauri does for a command that needs the library, which no failure of the command's own stands for. */
    function withoutALibrary(backend: FakeBackend): FakeBackend {
      return Object.fromEntries(
        Object.entries(backend).map(([name, answer]) => [
          name,
          typeof answer === "function" && !ANSWERED_WITHOUT_A_LIBRARY.has(name)
            ? (...given: unknown[]) => {
                asked.push(name);
                if (launch.problem !== null) {
                  throw new Error("state not managed for field `library`");
                }
                return Reflect.apply(answer, undefined, given) as unknown;
              }
            : answer,
        ]),
      ) as unknown as FakeBackend;
    }

    testOnlyInItsWebview(platform);
    test.use({
      platform,
      backend: withoutALibrary({
        ...DEFAULT_BACKEND,
        libraryProblem: () => launch.problem,
        openProjectLink: (link) => {
          reported.push(link);
          return null;
        },
        setScreenshotMode: (isOn) => {
          screenshotMode.push(isOn);
        },
      }),
    });

    test.beforeEach(async ({ page }) => {
      launch.problem = "couldNotOpen";
      asked.length = 0;
      reported.length = 0;
      screenshotMode.length = 0;
      await page.addInitScript(() => {
        const key = "omnileaf.screenshotMode";
        localStorage.setItem(
          key,
          localStorage.getItem(key) ??
            JSON.stringify({ activity: { kind: "on" } }),
        );
      });
      await page.goto("/");
      await page.getByRole("button", { name: "Report a problem" }).click();
      await expect.poll(() => reported).toEqual(["newIssue"]);
    });

    test("asks nothing of it and shows no error over the problem", async ({
      page,
    }) => {
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      expect(asked).toEqual([]);
    });

    test("works as usual on the page after it opens again", async ({
      page,
    }) => {
      launch.problem = null;

      await page.reload();

      await expect(
        page.getByRole("heading", { level: 1, name: "Library" }),
      ).toBeVisible();
      await expect
        .poll(() => asked)
        .toEqual(
          expect.arrayContaining(["libraryFolderScans", "setAppLanguage"]),
        );
      expect(screenshotMode).toEqual([true]);
    });
  });
}
