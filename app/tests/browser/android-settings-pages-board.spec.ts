import type { Locator, Page } from "@playwright/test";

import { NEW_APP_LOCK } from "../../src/lib/app-lock/app-lock.ts";
import { BLUE_WALLPAPER } from "../sample-wallpaper.ts";
import { ANDROID_SCREENS } from "./android-screens.ts";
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

const SEGMENTED_ROWS = ["Interface text size", "Long press takes"] as const;

function segmentedRow(page: Page, name: string): Locator {
  return page.getByRole("radiogroup", { name });
}

async function endGap(inner: Locator, outer: Locator): Promise<number> {
  const innerBox = await boxOf(inner);
  const outerBox = await boxOf(outer);
  return outerBox.x + outerBox.width - (innerBox.x + innerBox.width);
}

for (const { name: held, viewport } of ANDROID_SCREENS) {
  test.describe(
    `Settings › Accessibility on an Android ${held}`,
    { tag: "@native" },
    () => {
      if (viewport !== undefined) {
        test.use({ viewport });
      }
      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's settings pages");
      });

      for (const name of SEGMENTED_ROWS) {
        test(`ends ${name}'s buttons 24px from the edge`, async ({ page }) => {
          await page.goto("/settings/accessibility");
          const buttons = segmentedRow(page, name);

          expect(
            await endGap(buttons, buttons.locator("xpath=..")),
          ).toBeCloseTo(ROW_END, 0);
        });
      }
    },
  );
}

const CHEVRON = "[data-icon=chevron-right]";
const NOTE_UNDER_GROUP = 8;
const NOTE_LINE_HEIGHT = "20px";

function appLockRow(page: Page): Locator {
  return page.getByRole("link", { name: /^App lock/ });
}

function privacyNote(page: Page): Locator {
  return page.getByText(/^Nothing leaves this phone/);
}

test.describe(
  "Settings › Privacy and security on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
    });

    test("ends App lock's row, and only it, with a chevron 24px from the edge", async ({
      page,
    }) => {
      await page.goto("/settings/privacy");
      const row = appLockRow(page);

      await expect(row.locator(CHEVRON)).toHaveCount(1);
      expect(await endGap(row.locator(CHEVRON), row)).toBeCloseTo(ROW_END, 0);
      await expect(
        page.getByRole("link", { name: /^Screenshot mode/ }).locator(CHEVRON),
      ).toHaveCount(0);
    });

    test("sets its note's first line and icon 8px under Crash reports, in 20px lines", async ({
      page,
    }) => {
      await page.goto("/settings/privacy");
      const reports = await boxOf(
        page.getByRole("radiogroup", { name: "Crash reports" }),
      );
      const note = page.locator("p", { has: privacyNote(page) });
      const noteBox = await boxOf(note);
      const icon = await boxOf(note.locator("[data-icon=shield-check]"));
      const paddingTop = await note.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).paddingTop),
      );

      expect(noteBox.y + paddingTop - (reports.y + reports.height)).toBeCloseTo(
        NOTE_UNDER_GROUP,
        0,
      );
      expect(icon.y - (reports.y + reports.height)).toBeCloseTo(
        NOTE_UNDER_GROUP,
        0,
      );
      await expect(note).toHaveCSS("line-height", NOTE_LINE_HEIGHT);
    });
  },
);

test.describe(
  "Settings › Privacy and security on an Android tablet",
  { tag: "@native" },
  () => {
    test.use({ viewport: TABLET });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's tablet look");
    });

    test("ends App lock's row with the phone's chevron, 24px from the edge", async ({
      page,
    }) => {
      await page.goto("/settings/privacy");
      const row = appLockRow(page);

      await expect(row.locator(CHEVRON)).toHaveCount(1);
      expect(await endGap(row.locator(CHEVRON), row)).toBeCloseTo(ROW_END, 0);
    });
  },
);

const LINE_UNDER_CARD = 8;
const HEADING_UNDER_LINE = 12;

function lockCard(page: Page): Locator {
  return page.getByRole("switch", { name: "Lock Omnileaf" }).locator("..");
}

function startAppLock(page: Page): Locator {
  return page.locator("[data-settings-group]", {
    has: page.getByRole("radiogroup", { name: "Start app lock" }),
  });
}

for (const { name: held, viewport } of ANDROID_SCREENS) {
  test.describe(
    `Settings › Privacy and security › App lock on an Android ${held}`,
    { tag: "@native" },
    () => {
      if (viewport !== undefined) {
        test.use({ viewport });
      }
      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's settings pages");
      });

      test("draws a full-width line 8px under the switch card, Start app lock 12px under it", async ({
        page,
      }) => {
        await page.goto("/settings/privacy/app-lock");
        const card = await boxOf(lockCard(page));
        const group = startAppLock(page).first();
        const line = await boxOf(group);
        const heading = await boxOf(
          page.getByRole("heading", { name: "Start app lock" }),
        );

        await expect(group).toHaveCSS("border-top-width", "1px");
        expect(line.y - (card.y + card.height)).toBeCloseTo(LINE_UNDER_CARD, 0);
        expect(heading.y - (line.y + 1)).toBeCloseTo(HEADING_UNDER_LINE, 0);
      });
    },
  );
}

const ONE_LINE_SWATCH_ROW = 56;
const TWO_LINE_SWATCH_ROW = 72;
const FOOTER_UNDER_COLOURS = 12;

function coloursChoice(page: Page, name: string): Locator {
  return page
    .getByRole("radiogroup", { name: "Colours" })
    .getByRole("radio", { name });
}

for (const { name: held, viewport } of ANDROID_SCREENS) {
  test.describe(
    `Settings › Appearance on an Android ${held}`,
    { tag: "@native" },
    () => {
      if (viewport !== undefined) {
        test.use({ viewport });
      }
      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's settings pages");
      });

      test("draws the Colours choices as 72px two-line and 56px one-line rows", async ({
        page,
      }) => {
        await page.goto("/settings/appearance");

        expect(
          (await boxOf(coloursChoice(page, "Omnileaf"))).height,
        ).toBeCloseTo(TWO_LINE_SWATCH_ROW, 0);
        expect(
          (await boxOf(coloursChoice(page, "From your wallpaper"))).height,
        ).toBeCloseTo(ONE_LINE_SWATCH_ROW, 0);
      });

      test("sets its footer 12px under the Colours choices", async ({
        page,
      }) => {
        await page.goto("/settings/appearance");
        const colours = await boxOf(
          page.getByRole("radiogroup", { name: "Colours" }),
        );
        const footer = await boxOf(
          page.getByText("Covers and pages keep their own colours."),
        );

        expect(footer.y - (colours.y + colours.height)).toBeCloseTo(
          FOOTER_UNDER_COLOURS,
          0,
        );
      });
    },
  );
}
