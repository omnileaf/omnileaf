import type { Locator, Page } from "@playwright/test";

import { NEW_APP_LOCK } from "../../src/lib/app-lock/app-lock.ts";
import { BLUE_WALLPAPER } from "../sample-wallpaper.ts";
import {
  boxOf,
  expect,
  MEDIUM_MIN_WIDTH,
  onPlatform,
  test,
} from "./fixtures.ts";

test.use({
  backend: {
    ...onPlatform("android").backend,
    appLock: () => ({ ...NEW_APP_LOCK, isOn: true }),
    wallpaperColours: () => BLUE_WALLPAPER,
  },
});

const TABLET = { width: MEDIUM_MIN_WIDTH + 100, height: 1000 } as const;
const ROW_END = 24;
const TABLET_ROW_END = 16;

const SEGMENTED_ROWS = ["Interface text size", "Long press takes"] as const;

function segmentedRow(page: Page, name: string): Locator {
  return page.getByRole("radiogroup", { name });
}

async function endGap(inner: Locator, outer: Locator): Promise<number> {
  const innerBox = await boxOf(inner);
  const outerBox = await boxOf(outer);
  return outerBox.x + outerBox.width - (innerBox.x + innerBox.width);
}

test.describe(
  "Settings › Accessibility on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
    });

    for (const name of SEGMENTED_ROWS) {
      test(`ends ${name}'s buttons 24px from the edge`, async ({ page }) => {
        await page.goto("/settings/accessibility");
        const buttons = segmentedRow(page, name);

        expect(await endGap(buttons, buttons.locator("xpath=.."))).toBeCloseTo(
          ROW_END,
          0,
        );
      });
    }
  },
);

test.describe(
  "Settings › Accessibility on an Android tablet, which keeps its own look",
  { tag: "@native" },
  () => {
    test.use({ viewport: TABLET });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's tablet look");
    });

    test("keeps the text size buttons 16px from the edge", async ({ page }) => {
      await page.goto("/settings/accessibility");
      const buttons = segmentedRow(page, "Interface text size");

      expect(await endGap(buttons, buttons.locator("xpath=.."))).toBeCloseTo(
        TABLET_ROW_END,
        0,
      );
    });
  },
);
