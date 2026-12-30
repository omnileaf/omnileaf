import { sampleSeriesId } from "../../../src/lib/sample-library/sample-library.ts";
import type { Locator, Page } from "@playwright/test";

import {
  expect,
  FAKE_APP_VERSION,
  openFakeApp,
  test,
} from "../../browser/fixtures.ts";
import {
  sampleLibraryOn,
  SCREENS,
  type Screen,
  serveSampleArt,
  visit,
} from "../../browser/screens.ts";
import type { WhatsNew } from "../../../src/lib/ipc/bindings.ts";
import { failUnlessServing } from "../pinned-container.ts";
import {
  finishMovingWhileHeld,
  fireDueTimersThenHold,
  FIXED_NOW,
  fixTheClock,
  settleDrawing,
} from "../ready-to-shoot.ts";
import { backendAtFixedTime } from "./backend-at-fixed-time.ts";
import {
  type Baseline,
  isRoutePlatform,
  leftOutOn,
  MISSING_PAGE_HEADING,
  SHOT_ROUTES,
} from "./route-table.ts";
import {
  SAMPLE_CRATE_LICENCE,
  SAMPLE_CRATE_NAME,
  serveSampleLicences,
} from "./sample-licences.ts";

interface RouteState {
  readonly screen: Screen;
  readonly reach?: (page: Page) => Promise<void>;
}

const THEMES = ["light", "dark"] as const;
const EARLIER_VERSION = "1.2.2";

const SAMPLE_NOTES: WhatsNew = {
  installed: {
    version: FAKE_APP_VERSION,
    entries: [
      { kind: "feat", summary: "A sample feature note" },
      { kind: "fix", summary: "A sample fix note" },
      { kind: "perf", summary: "A sample speed note" },
    ],
  },
  earlier: [
    {
      version: EARLIER_VERSION,
      entries: [{ kind: "fix", summary: "An earlier sample fix note" }],
    },
  ],
};

function sweptScreen(name: string): Screen {
  const screen = SCREENS.find((swept) => swept.name === name);
  if (screen === undefined) {
    throw new Error(`the screen sweep names no screen ${JSON.stringify(name)}`);
  }
  return screen;
}

function swept(name: string): RouteState {
  return { screen: sweptScreen(name) };
}

function sampleRoute(
  path: string,
  changes: Partial<Pick<Screen, "backend" | "prepare" | "shows">> = {},
): RouteState {
  return {
    screen: {
      name: path,
      backend: sampleLibraryOn,
      prepare: serveSampleArt,
      open: async (page) => {
        await page.goto(path);
      },
      shows: [],
      ...changes,
    },
  };
}

async function serveSampleArtAndLicences(page: Page): Promise<void> {
  await serveSampleArt(page);
  await serveSampleLicences(page);
}

function controlBars(page: Page): Locator {
  return page.locator("main > header, main > div:has(input[type=range])");
}

function restingCount(page: Page): Locator {
  return page.locator("main [data-reader-resting-count]");
}

async function expectControls(
  page: Page,
  state: "shown" | "hidden",
): Promise<void> {
  const bars = await controlBars(page).all();
  expect(bars).toHaveLength(2);
  for (const bar of bars) {
    await expect(bar).toHaveCSS("opacity", state === "shown" ? "1" : "0");
  }
  await expect(restingCount(page)).toBeVisible({ visible: state === "hidden" });
}

const CONTROLS_HIDE_AFTER_MS = 3_100;

/** The reader arms its hide timer from two animation frames, and a held clock leaves that chain waiting when the frames had not run yet, so this runs the clock past the delay. */
async function letTheControlsHide(page: Page): Promise<void> {
  await page.clock.runFor(CONTROLS_HIDE_AFTER_MS);
  await expectControls(page, "hidden");
}

const READER = sweptScreen("reader with a book open");

const ROUTE_STATES = {
  library: swept("library"),
  browse: swept("browse"),
  history: swept("history"),
  search: swept("search results"),
  series: swept("series"),
  "series-edit": swept("series details"),
  "series-volume": sampleRoute(`/series/${sampleSeriesId(21)}/volume/1`),
  creator: swept("creator"),
  reader: {
    screen: READER,
    reach: async (page) => {
      await letTheControlsHide(page);
      await page.getByRole("button", { name: "Show the controls" }).click();
      await expectControls(page, "shown");
    },
  },
  "reader-page": {
    screen: READER,
    reach: letTheControlsHide,
  },
  "first-launch": swept("first launch welcome"),
  "first-launch-welcome-back": swept("first launch welcome back"),
  "first-launch-your-backup": swept("first launch your backup"),
  "first-launch-backups-here": swept(
    "first launch with backups in the home folder",
  ),
  "first-launch-from-your-backup": swept("first launch folders from a backup"),
  "missing-page": swept("missing page"),
  settings: swept("settings"),
  "settings-library": swept("library settings"),
  "settings-library-adult-content": swept("adult content settings"),
  "settings-library-tabs": swept("library tab settings"),
  "settings-library-tabs-opens-on": sampleRoute(
    "/settings/library/tabs/opens-on",
  ),
  "settings-library-tags": swept("tag settings"),
  "settings-library-folders": swept("folder guide"),
  "settings-library-hidden-types": swept("hidden file types"),
  "settings-appearance": swept("appearance settings"),
  "settings-reading": swept("reading settings"),
  "settings-reading-mode": sampleRoute("/settings/reading/reading-mode"),
  "settings-reading-tap-zones": sampleRoute("/settings/reading/tap-zones"),
  "settings-accessibility": sampleRoute("/settings/accessibility"),
  "settings-general": swept("general settings"),
  "settings-general-language": swept("language settings"),
  "settings-general-opens-on": sampleRoute("/settings/general/opens-on"),
  "settings-general-time-format": sampleRoute("/settings/general/time-format"),
  "settings-advanced": swept("advanced settings"),
  "settings-advanced-animations": swept("animation settings"),
  "settings-advanced-keep-undo": sampleRoute("/settings/advanced/keep-undo"),
  "settings-backups": sampleRoute("/settings/backups", {
    backend: (platform) => sampleLibraryOn(platform, { backups: "recent" }),
  }),
  "settings-storage": swept("storage settings"),
  "settings-about": swept("about"),
  "settings-about-whats-new": sampleRoute("/settings/about/whats-new", {
    backend: (platform) => ({
      ...sampleLibraryOn(platform),
      whatsNew: () => SAMPLE_NOTES,
    }),
  }),
  "settings-about-whats-new-version": sampleRoute(
    `/settings/about/whats-new/${EARLIER_VERSION}`,
    {
      backend: (platform) => ({
        ...sampleLibraryOn(platform),
        whatsNew: () => SAMPLE_NOTES,
      }),
    },
  ),
  "settings-about-licences": sampleRoute("/settings/about/licences", {
    prepare: serveSampleArtAndLicences,
    shows: [(page) => page.getByText(SAMPLE_CRATE_NAME, { exact: true })],
  }),
  "settings-about-licence": sampleRoute(SAMPLE_CRATE_LICENCE, {
    prepare: serveSampleArtAndLicences,
  }),
  "settings-about-report": swept("problem report"),
  "settings-about-reports": swept("your reports with two kept"),
  "settings-privacy": swept("privacy settings"),
  "settings-privacy-app-lock": sampleRoute("/settings/privacy/app-lock"),
  "settings-privacy-permissions": swept("permissions"),
  "settings-privacy-screenshot-mode": swept("screenshot mode settings"),
  "settings-privacy-screenshot-mode-turn-off-after": sampleRoute(
    "/settings/privacy/screenshot-mode/turn-off-after",
  ),
} as const satisfies Record<Baseline, RouteState>;

test.beforeEach(async ({ request, baseURL }) => {
  await failUnlessServing(request, baseURL);
});

for (const theme of THEMES) {
  test.describe(`in the ${theme} theme`, () => {
    test.use({ colorScheme: theme });

    for (const shot of SHOT_ROUTES) {
      const { baseline, heading } = shot;
      const { screen, reach }: RouteState = ROUTE_STATES[baseline];
      test(`draws ${baseline}`, async ({ browser, platform }) => {
        if (!isRoutePlatform(platform)) {
          throw new Error(
            `a route project draws one of the route table's platforms, not ${String(platform)}`,
          );
        }
        const reason = leftOutOn(shot, platform);
        test.skip(reason !== undefined, reason);
        const context = await browser.newContext();
        try {
          const page = await openFakeApp(
            context,
            backendAtFixedTime(screen.backend(platform), FIXED_NOW),
          );
          await fixTheClock(page);
          await visit(page, screen, platform);
          await expect(
            page.getByRole("heading", { level: 1, name: heading, exact: true }),
          ).toBeVisible();
          if (heading !== MISSING_PAGE_HEADING) {
            await expect(
              page.getByRole("heading", { name: MISSING_PAGE_HEADING }),
            ).toHaveCount(0);
          }
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await settleDrawing(page.locator("body"));
          await fireDueTimersThenHold(page);
          await reach?.(page);
          await finishMovingWhileHeld(page);

          await expect(page).toHaveScreenshot(`${baseline}-${theme}.png`);
        } finally {
          await context.close();
        }
      });
    }
  });
}
