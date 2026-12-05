import { sampleSeriesId } from "../../../src/lib/sample-library/sample-library.ts";
import type { Locator, Page } from "@playwright/test";

import { expect, openFakeApp, test } from "../../browser/fixtures.ts";
import {
  sampleLibraryOn,
  SCREENS,
  type Screen,
  serveSampleArt,
  visit,
} from "../../browser/screens.ts";
import { failUnlessServing } from "../pinned-container.ts";
import {
  finishMovingWhileHeld,
  fireDueTimersThenHold,
  FIXED_NOW,
  fixTheClock,
  settleDrawing,
} from "../ready-to-shoot.ts";
import { backendAtFixedTime } from "./backend-at-fixed-time.ts";

interface RouteState {
  readonly baseline: string;
  readonly screen: Screen;
  readonly reach?: (page: Page) => Promise<void>;
}

const THEMES = ["light", "dark"] as const;
const EARLIER_VERSION = "1.2.2";

const SWEPT_ROUTES = [
  ["library", "library"],
  ["browse", "browse"],
  ["history", "history"],
  ["search", "search results"],
  ["series", "series"],
  ["series-edit", "series details"],
  ["creator", "creator"],
  ["first-launch", "first launch welcome"],
  ["missing-page", "missing page"],
  ["settings", "settings"],
  ["settings-library", "library settings"],
  ["settings-library-adult-content", "adult content settings"],
  ["settings-library-tabs", "library tab settings"],
  ["settings-library-tags", "tag settings"],
  ["settings-library-folders", "folder guide"],
  ["settings-appearance", "appearance settings"],
  ["settings-reading", "reading settings"],
  ["settings-general", "general settings"],
  ["settings-general-language", "language settings"],
  ["settings-advanced", "advanced settings"],
  ["settings-advanced-animations", "animation settings"],
  ["settings-storage", "storage settings"],
  ["settings-about", "about"],
  ["settings-about-licences", "licences"],
  ["settings-about-licence", "licence of the longest package name"],
  ["settings-about-report", "problem report"],
  ["settings-about-reports", "your reports with two kept"],
  ["settings-privacy", "privacy settings"],
  ["settings-privacy-permissions", "permissions"],
  ["settings-privacy-screenshot-mode", "screenshot mode settings"],
] as const;

const UNSWEPT_ROUTES = [
  ["series-volume", `/series/${sampleSeriesId(4)}/volume/2`],
  ["settings-accessibility", "/settings/accessibility"],
  ["settings-general-opens-on", "/settings/general/opens-on"],
  ["settings-general-time-format", "/settings/general/time-format"],
  ["settings-privacy-app-lock", "/settings/privacy/app-lock"],
  ["settings-about-whats-new", "/settings/about/whats-new"],
  [
    "settings-about-whats-new-version",
    `/settings/about/whats-new/${EARLIER_VERSION}`,
  ],
] as const;

function sweptScreen(name: string): Screen {
  const screen = SCREENS.find((swept) => swept.name === name);
  if (screen === undefined) {
    throw new Error(`the screen sweep names no screen ${JSON.stringify(name)}`);
  }
  return screen;
}

function sampleRoute(path: string): Screen {
  return {
    name: path,
    backend: sampleLibraryOn,
    prepare: serveSampleArt,
    open: async (page) => {
      await page.goto(path);
    },
    shows: [(page) => page.getByRole("heading", { level: 1 }).first()],
  };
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

const READER_STATES: readonly RouteState[] = [
  {
    baseline: "reader",
    screen: sweptScreen("reader with a book open"),
    reach: async (page) => {
      await expectControls(page, "hidden");
      await page.getByRole("button", { name: "Show the controls" }).click();
      await expectControls(page, "shown");
    },
  },
  {
    baseline: "reader-page",
    screen: sweptScreen("reader with a book open"),
    reach: async (page) => {
      await expectControls(page, "hidden");
    },
  },
];

const ROUTE_STATES: readonly RouteState[] = [
  ...SWEPT_ROUTES.map(([baseline, name]) => ({
    baseline,
    screen: sweptScreen(name),
  })),
  ...UNSWEPT_ROUTES.map(([baseline, path]) => ({
    baseline,
    screen: sampleRoute(path),
  })),
  ...READER_STATES,
];

test.beforeEach(async ({ request, baseURL }) => {
  await failUnlessServing(request, baseURL);
});

for (const theme of THEMES) {
  test.describe(`in the ${theme} theme`, () => {
    test.use({ colorScheme: theme });

    for (const { baseline, screen, reach } of ROUTE_STATES) {
      test(`draws ${baseline}`, async ({ browser, platform }) => {
        if (platform === undefined) {
          throw new Error("a route project names the platform it draws");
        }
        const context = await browser.newContext();
        try {
          const page = await openFakeApp(
            context,
            backendAtFixedTime(screen.backend(platform), FIXED_NOW),
          );
          await fixTheClock(page);
          await visit(page, screen, platform);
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
