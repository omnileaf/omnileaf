import type { Page } from "@playwright/test";

import type { UpdateStatus } from "../../src/lib/ipc/bindings.ts";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  test,
  testOnlyInItsWebview,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const SERIES = sampleSeries(6);
const VERSION = "0.2.0";
const HEADLINE = "Series pages show Volumes, Chapters and Specials as tabs";
const TITLE = `Omnileaf ${VERSION} is available`;
const TABLET = { width: 820, height: 1180 };
const BANNER = {
  height: 144,
  underCountLine: 24,
  inset: 16,
  firstLine: 24,
  actionsAbove: 8,
  buttonInset: 12,
  buttonGap: 8,
  menuIcon: 20,
} as const;

function newer(
  notice: "shown" | "snoozed" | "skipped",
  headline: string | null = HEADLINE,
): UpdateStatus {
  return {
    isAutomatic: true,
    release: {
      kind: "newer",
      version: VERSION,
      headline,
      releasePage: `https://github.com/omnileaf/omnileaf/releases/tag/v${VERSION}`,
      notice,
    },
  };
}

let status: UpdateStatus = newer("shown");
let asked: string[] = [];
let isBrowserMissing = false;

const BUILD_WITH_THE_CHECK: FakeBackend = {
  ...DEFAULT_BACKEND,
  appInfo: () => ({ ...fakeAppInfo("android"), checksForUpdates: true }),
  librarySeries: pagedSeries(() => SERIES),
  librarySeriesCount: () => SERIES.length,
  updateStatus: () => status,
  updateNotices: () => ({
    isOn: false,
    canShow: true,
  }),
  rememberUpdateNoticeWords: () => null,
  checkForUpdatesIfDue: () => ({ outcome: null, status }),
  snoozeUpdate: (version) => {
    asked.push(`snooze ${version}`);
    status = newer("snoozed");
    return status;
  },
  skipUpdate: (version) => {
    asked.push(`skip ${version}`);
    status = newer("skipped");
    return status;
  },
  openReleasePage: () => {
    asked.push("open release page");
    if (isBrowserMissing) {
      throw new CommandFailure({
        code: "browserUnavailable",
        message: "the browser could not be opened",
      });
    }
    return null;
  },
};

test.use({ backend: BUILD_WITH_THE_CHECK });

testOnlyInItsWebview("android");

test.beforeEach(() => {
  status = newer("shown");
  asked = [];
  isBrowserMissing = false;
});

function banner(page: Page) {
  return page.getByRole("status").filter({ hasText: TITLE });
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
}

test.describe("the update banner in the Library", () => {
  test("names the version and the first line of its notes, with its actions", async ({
    page,
  }) => {
    await openLibrary(page);

    await expect(banner(page)).toContainText(HEADLINE);
    await expect(
      banner(page).getByRole("button", { name: "View release" }),
    ).toBeVisible();
    await expect(
      banner(page).getByRole("button", { name: "Not now" }),
    ).toBeVisible();
    await expect(
      banner(page).getByRole("button", { name: "More for this notice" }),
    ).toBeVisible();
  });

  test("leaves the line out when the release has no notes", async ({
    page,
  }) => {
    status = newer("shown", null);

    await openLibrary(page);

    await expect(banner(page)).toBeVisible();
    await expect(
      banner(page).locator("[data-slot=alert-description]"),
    ).toHaveCount(0);
  });

  test("opens the release page", async ({ page }) => {
    await openLibrary(page);

    await banner(page).getByRole("button", { name: "View release" }).click();

    await expect.poll(() => asked).toEqual(["open release page"]);
    await expect(banner(page)).toBeVisible();
  });

  test("says so when the browser could not open the release page", async ({
    page,
  }) => {
    isBrowserMissing = true;
    await openLibrary(page);

    await banner(page).getByRole("button", { name: "View release" }).click();

    await expect(page.getByRole("alert")).toContainText(
      "Couldn’t open your browser. Try again.",
    );
  });

  test("puts the version off with Not now", async ({ page }) => {
    await openLibrary(page);

    await banner(page).getByRole("button", { name: "Not now" }).click();

    await expect(banner(page)).toHaveCount(0);
    expect(asked).toEqual([`snooze ${VERSION}`]);
  });

  test("skips the version from the notice's menu", async ({ page }) => {
    await openLibrary(page);

    await banner(page)
      .getByRole("button", { name: "More for this notice" })
      .click();
    await page.getByRole("menuitem", { name: "Skip this version" }).click();

    await expect(banner(page)).toHaveCount(0);
    expect(asked).toEqual([`skip ${VERSION}`]);
  });

  test("shows nothing for a version put off or skipped", async ({ page }) => {
    status = newer("snoozed");

    await openLibrary(page);

    await expect(banner(page)).toHaveCount(0);
  });

  test("steps aside while series are being selected", async ({ page }) => {
    await openLibrary(page);
    await expect(banner(page)).toBeVisible();

    await page.getByRole("button", { name: "More for the library" }).click();
    await panelAtRest(page);
    await page.getByRole("menuitem", { name: "Select" }).click();

    await expect(banner(page)).toHaveCount(0);
  });

  test("shows on a tablet too", async ({ page }) => {
    await page.setViewportSize(TABLET);

    await openLibrary(page);

    await expect(banner(page)).toBeVisible();
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme, menu open`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openLibrary(page);
      await banner(page)
        .getByRole("button", { name: "More for this notice" })
        .click();
      await expect(
        page.getByRole("menuitem", { name: "Skip this version" }),
      ).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("the update banner on an Android phone", () => {
  test.beforeEach(({ page }) => {
    test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "phones only");
  });

  test("fills the banner in the higher container tone with its line in the title's ink", async ({
    page,
  }) => {
    await openLibrary(page);

    await expect(banner(page)).toHaveCSS(
      "background-color",
      await tokenColour(page, "--color-android-container-high"),
    );
    await expect(banner(page).getByText(HEADLINE)).toHaveCSS(
      "color",
      await tokenColour(page, "--color-foreground"),
    );
  });

  test("sits 24px under the count line, 144px tall, its line straight under the title's row", async ({
    page,
  }) => {
    await openLibrary(page);

    const box = await boxOf(banner(page));
    const count = await boxOf(
      page.locator("main header").getByText(`${String(SERIES.length)} series`),
    );
    const line = await boxOf(banner(page).getByText(HEADLINE));

    expect(box.y - (count.y + count.height)).toBeCloseTo(
      BANNER.underCountLine,
      0,
    );
    expect(box.height).toBeCloseTo(BANNER.height, 0);
    expect(line.y - box.y).toBeCloseTo(BANNER.inset + BANNER.firstLine, 0);
  });

  test("lines View release's words up with the title, 8px under the line, Not now 8px after it", async ({
    page,
  }) => {
    await openLibrary(page);

    const title = await boxOf(banner(page).getByText(TITLE));
    const line = await boxOf(banner(page).getByText(HEADLINE));
    const view = await boxOf(
      banner(page).getByRole("button", { name: "View release" }),
    );
    const later = await boxOf(
      banner(page).getByRole("button", { name: "Not now" }),
    );

    expect(title.x - view.x).toBeCloseTo(BANNER.buttonInset, 0);
    expect(view.y - (line.y + line.height)).toBeCloseTo(BANNER.actionsAbove, 0);
    expect(later.x - (view.x + view.width)).toBeCloseTo(BANNER.buttonGap, 0);
  });

  test("sets Skip this version's icon at 20px in the muted ink", async ({
    page,
  }) => {
    await openLibrary(page);

    await banner(page)
      .getByRole("button", { name: "More for this notice" })
      .click();
    const icon = page
      .getByRole("menuitem", { name: "Skip this version" })
      .locator("[data-icon], svg")
      .first();

    expect((await boxOf(icon)).width).toBeCloseTo(BANNER.menuIcon, 0);
    await expect(icon).toHaveCSS(
      "color",
      await tokenColour(page, "--color-muted"),
    );
  });
});

test.describe("the update banner on an Android tablet", () => {
  test.use({ viewport: TABLET });

  test("leads Skip this version with the phone's Material symbol", async ({
    page,
  }) => {
    await openLibrary(page);

    await banner(page)
      .getByRole("button", { name: "More for this notice" })
      .click();
    const skip = page.getByRole("menuitem", { name: "Skip this version" });

    expect((await boxOf(skip.locator("[data-icon]"))).width).toBeCloseTo(
      BANNER.menuIcon,
      0,
    );
    await expect(skip.locator("svg")).toHaveCount(0);
  });
});

test.describe("the update banner on About", () => {
  test("comes first, above the app's name", async ({ page }) => {
    await page.goto("/settings/about");
    await expect(banner(page)).toBeVisible();

    const main = page.getByRole("main");
    const bannerTop = (await banner(page).boundingBox())?.y ?? Infinity;
    const nameTop =
      (await main.getByRole("heading", { name: "Omnileaf" }).boundingBox())
        ?.y ?? -Infinity;

    expect(bannerTop).toBeLessThan(nameTop);
  });
});

test.describe("a build without the check", () => {
  test.use({
    backend: { ...BUILD_WITH_THE_CHECK, appInfo: () => fakeAppInfo("android") },
  });

  test("shows no update banner", async ({ page }) => {
    await openLibrary(page);

    await expect(banner(page)).toHaveCount(0);
  });
});

test.describe("an empty library", () => {
  test.use({
    backend: {
      ...BUILD_WITH_THE_CHECK,
      librarySeries: () => ({ series: [], next: null }),
      librarySeriesCount: () => 0,
    },
  });

  test("shows no update banner", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("main")).toBeVisible();

    await expect(banner(page)).toHaveCount(0);
  });
});
