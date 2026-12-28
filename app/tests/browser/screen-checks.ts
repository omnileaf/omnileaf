import type { Browser, Page, ViewportSize } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  accessibilityViolations,
  expect,
  IPAD_USER_AGENT,
  IPHONE_USER_AGENT,
  MEDIUM_MIN_WIDTH,
  openFakeApp,
  platformsShownBy,
  screenSizeAt,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { iconsOffTheirLine } from "./icon-lines.ts";
import { pressesBehindOpenMenu } from "./presses-behind-menu.ts";
import { SCREENS, type Screen, visit } from "./screens.ts";
import { SCREEN_SWEEP_TAG } from "../test-group.ts";
import { targetsTooSmall } from "./target-sizes.ts";
import { overlaps, textClippedUnmarked } from "./text-fit.ts";

type Theme = "light" | "dark";

const MENU_TEXT_SHOWN = 60;
const HAS_WORDS = /\S/u;

export type PlatformPace = "side by side" | "one after another";

export interface ScreenCheck {
  readonly name: string;
  readonly problemsOn: (
    page: Page,
    excusedIcons?: string,
  ) => Promise<readonly string[]>;
}

async function unnamedMenus(page: Page): Promise<readonly string[]> {
  const named = page.getByRole("menu", { name: HAS_WORDS });
  const problems: string[] = [];
  for (const menu of await page.getByRole("menu").all()) {
    if ((await menu.and(named).count()) === 0) {
      const text = await menu.innerText();
      problems.push(
        `a menu with no name: ${text.replaceAll(/\s+/gu, " ").slice(0, MENU_TEXT_SHOWN)}`,
      );
    }
  }
  return problems;
}

const CHECKS: readonly ScreenCheck[] = [
  {
    name: "scrolls nothing sideways",
    problemsOn: (page) => sidewaysOverflow(page, "body"),
  },
  {
    name: "cuts no text off without an ellipsis or a line clamp",
    problemsOn: textClippedUnmarked,
  },
  {
    name: "overlaps no text or controls",
    problemsOn: overlaps,
  },
  {
    name: "centres each leading icon on its first line",
    problemsOn: (page, excusedIcons) => iconsOffTheirLine(page, excusedIcons),
  },
  {
    name: "offers targets its platform can reach",
    problemsOn: targetsTooSmall,
  },
  {
    name: "names every open menu",
    problemsOn: unnamedMenus,
  },
  {
    name: "takes no press behind an open menu",
    problemsOn: pressesBehindOpenMenu,
  },
  {
    name: "has no accessibility violations",
    problemsOn: async (page) =>
      (await accessibilityViolations(page)).flatMap((violation) =>
        violation.nodes.map(
          (node) => `${violation.id} on ${node.target.join(" ")}`,
        ),
      ),
  },
];

export function appleUserAgentAt(viewport: ViewportSize | null): string {
  return viewport !== null && screenSizeAt(viewport.width) === "phone"
    ? IPHONE_USER_AGENT
    : IPAD_USER_AGENT;
}

async function checkScreen(
  browser: Browser,
  screen: Screen,
  {
    platform,
    theme,
    checks,
  }: { platform: Platform; theme: Theme; checks: readonly ScreenCheck[] },
): Promise<void> {
  const context = await browser.newContext();
  try {
    const page = await openFakeApp(context, screen.backend(platform));
    await visit(page, screen, platform);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

    for (const check of checks) {
      expect
        .soft(
          await check.problemsOn(page, screen.excusedIcons?.(platform)),
          `${check.name} on ${platform}`,
        )
        .toEqual([]);
    }
  } finally {
    await context.close();
  }
}

async function checkEachPlatform(
  platforms: readonly Platform[],
  pace: PlatformPace,
  check: (platform: Platform) => Promise<void>,
): Promise<void> {
  if (pace === "one after another") {
    for (const platform of platforms) {
      await check(platform);
    }
    return;
  }
  const settled = await Promise.allSettled(platforms.map(check));
  const failed = settled.find(
    (outcome): outcome is PromiseRejectedResult =>
      outcome.status === "rejected",
  );
  if (failed !== undefined) {
    throw failed.reason;
  }
}

export function checkEveryScreenIn(
  theme: Theme,
  {
    checks,
    passes,
    pace,
  }: {
    checks: readonly ScreenCheck[];
    passes: string;
    pace: PlatformPace;
  } = {
    checks: CHECKS,
    passes: "passes the screen checks",
    pace: "side by side",
  },
): void {
  test.use({
    colorScheme: theme,
    userAgent: async ({ browserName, hasTouch, userAgent, viewport }, use) => {
      const showsIos = platformsShownBy({ browserName, hasTouch }).includes(
        "ios",
      );
      await use(showsIos ? appleUserAgentAt(viewport) : userAgent);
    },
  });

  for (const screen of SCREENS) {
    test(
      `${screen.name} ${passes}`,
      { tag: SCREEN_SWEEP_TAG },
      async ({ browser, browserName, hasTouch, viewport }) => {
        const isPhoneSized = (viewport?.width ?? 0) < MEDIUM_MIN_WIDTH;
        const platforms = platformsShownBy({ browserName, hasTouch }).filter(
          (platform) =>
            screen.isAndroidPhoneOnly !== true ||
            (platform === "android" && isPhoneSized),
        );
        test.skip(platforms.length === 0, "only an Android phone shows it");
        await checkEachPlatform(platforms, pace, (platform) =>
          test.step(`on ${platform}`, () =>
            checkScreen(browser, screen, { platform, theme, checks })),
        );
      },
    );
  }
}
