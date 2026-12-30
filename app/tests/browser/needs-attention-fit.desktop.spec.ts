import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  expect,
  IPAD_USER_AGENT,
  IPHONE_USER_AGENT,
  MEDIUM_MIN_WIDTH,
  openFakeApp,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { iconsOffTheirLine } from "./icon-lines.ts";
import { SCREENS, type Screen, visit } from "./screens.ts";
import { overlaps } from "./text-fit.ts";

const WIDTHS = [320, 360, 599, 600, 768, 839, 1024, 1280] as const;
const HEIGHT = 800;
const CENTRE_TOLERANCE_PX = 1;
const PLATFORMS_OF: Readonly<Record<string, readonly Platform[]>> = {
  chromium: ["android", "windows"],
  webkit: ["ios", "linux", "macos"],
};
const SCREEN_NAME = "library with a folder that looks empty";

function userAgentOf(platform: Platform, width: number): string | undefined {
  if (platform !== "ios") {
    return undefined;
  }
  return width < MEDIUM_MIN_WIDTH ? IPHONE_USER_AGENT : IPAD_USER_AGENT;
}

function control(page: Page): Locator {
  return page
    .getByRole("button", { name: "Needs attention: 1 thing" })
    .filter({ visible: true });
}

async function middleOfDigits(badge: Locator): Promise<[number, number]> {
  return badge.evaluate((element): [number, number] => {
    const digits = document.createRange();
    digits.selectNodeContents(element);
    const { x, y, width, height } = digits.getBoundingClientRect();
    return [x + width / 2, y + height / 2];
  });
}

async function expectControlFits(
  page: Page,
  screen: Screen,
  platform: Platform,
): Promise<void> {
  await visit(page, screen, platform);
  await expect(control(page)).toBeVisible();

  expect.soft(await sidewaysOverflow(page, "body")).toEqual([]);
  expect.soft(await overlaps(page)).toEqual([]);
  expect
    .soft(await iconsOffTheirLine(page, screen.excusedIcons?.(platform)))
    .toEqual([]);
  const badge = control(page)
    .locator("[data-slot=badge]")
    .filter({ visible: true });
  if ((await badge.count()) > 0) {
    const box = await boxOf(badge);
    const [x, y] = await middleOfDigits(badge);
    expect
      .soft(Math.abs(x - (box.x + box.width / 2)))
      .toBeLessThanOrEqual(CENTRE_TOLERANCE_PX);
    expect
      .soft(Math.abs(y - (box.y + box.height / 2)))
      .toBeLessThanOrEqual(CENTRE_TOLERANCE_PX);
  }
}

const SHOWN = Object.entries(PLATFORMS_OF).flatMap(([engine, platforms]) =>
  platforms.flatMap((platform) =>
    WIDTHS.map((width) => ({ engine, platform, width })),
  ),
);

for (const { engine, platform, width } of SHOWN) {
  test(`Needs attention fits beside everything else ${String(width)}px wide on ${platform}`, async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== engine, `${platform} is shown by ${engine}`);
    const screen = SCREENS.find(({ name }) => name === SCREEN_NAME);
    if (screen === undefined) {
      throw new Error(`no screen named ${SCREEN_NAME}`);
    }
    const isTouch = platform === "android" || platform === "ios";
    const userAgent = userAgentOf(platform, width);
    const context = await browser.newContext({
      viewport: { width, height: HEIGHT },
      hasTouch: isTouch,
      isMobile: isTouch,
      ...(userAgent === undefined ? {} : { userAgent }),
    });
    try {
      const page = await openFakeApp(context, screen.backend(platform));
      await expectControlFits(page, screen, platform);
    } finally {
      await context.close();
    }
  });
}
