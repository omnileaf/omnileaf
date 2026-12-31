import type { Page } from "@playwright/test";

import {
  accessibilityViolations,
  expect,
  LARGEST_TEXT_SCALE,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { readRightToLeft } from "./right-to-left.ts";
import { SCREENS, type Screen, visit } from "./screens.ts";
import {
  differing,
  growAndroidFontTo,
  growTextTo,
  widthSpilled,
  withFontScale,
  wordsIn,
} from "./words-look.ts";

const SIDEWAYS = { width: 1280, height: 800 } as const;
const UPRIGHT = { width: 800, height: 1280 } as const;
const PHONE = { width: 390, height: 844 } as const;
const PHONE_ON_ITS_SIDE = { width: 800, height: 360 } as const;
const FORMS = [
  { held: "a tablet on its side", viewport: SIDEWAYS },
  { held: "a tablet held upright", viewport: UPRIGHT },
  { held: "a phone on its side", viewport: PHONE_ON_ITS_SIDE },
] as const;
const SCHEMES = ["light", "dark"] as const;
const SHADE = "rgba(0, 0, 0, 0.32)";
const TEXT_SCALES = [1, LARGEST_TEXT_SCALE] as const;
const LARGEST_ANDROID_FONT = 200;
const SETTINGS_SCREENS = [
  "library settings with a folder that looks empty",
  "adult content settings",
  "library tab settings",
  "tag settings",
  "hidden file types",
  "appearance settings",
  "reading settings",
  "language settings",
  "advanced settings",
  "animation settings",
  "storage settings",
  "about",
  "licences",
  "problem report",
  "your reports with two kept",
  "privacy settings",
  "permissions",
  "screenshot mode settings",
] as const;

function screenNamed(name: string): Screen {
  const found = SCREENS.find((screen) => screen.name === name);
  if (found === undefined) {
    throw new Error(`no screen named ${name}`);
  }
  return found;
}

function shadeOf(page: Page): Promise<string> {
  return page
    .locator("[data-dialog-overlay], [data-alert-dialog-overlay]")
    .last()
    .evaluate((element) => getComputedStyle(element).backgroundColor);
}

testOnlyInItsWebview("android");

for (const { held, viewport } of FORMS) {
  test.describe(`Android's look on ${held}`, { tag: "@native" }, () => {
    test.use({ platform: "android", viewport });

    for (const name of ["library", "series", "settings", "search results"]) {
      const screen = screenNamed(name);

      test.describe(`the screen of ${name}`, () => {
        test.use({ backend: screen.backend("android") });

        test("draws every icon from Material's set", async ({ page }) => {
          await visit(page, screen, "android");

          expect(await page.locator("[data-icon]").count()).toBeGreaterThan(2);
          await expect(page.locator("svg.lucide")).toHaveCount(0);
        });
      });
    }

    for (const name of [
      "series details adding a person",
      "crash report prompt",
    ]) {
      const screen = screenNamed(name);

      test.describe(`the dialog of ${name}`, () => {
        test.use({ backend: screen.backend("android") });

        for (const colorScheme of SCHEMES) {
          test(`stands on Android's lighter shade in the ${colorScheme} theme`, async ({
            page,
          }) => {
            await page.emulateMedia({ colorScheme });
            await visit(page, screen, "android");
            await settle(
              page.locator("[role=dialog], [role=alertdialog]").last(),
            );

            expect(await shadeOf(page)).toBe(SHADE);
            expect(await accessibilityViolations(page)).toEqual([]);
          });
        }
      });
    }
  });
}

test.describe("Android's type beside the sidebar", { tag: "@native" }, () => {
  test.use({ platform: "android", viewport: SIDEWAYS });

  for (const { on, words, spacing } of [
    { on: "library", words: "Browse", spacing: 0.1 },
    { on: "history", words: "Earlier", spacing: 0.1 },
    { on: "first launch home folder", words: "Continue", spacing: 0.15 },
  ]) {
    const screen = screenNamed(on);

    test.describe(`the screen of ${on}`, () => {
      test.use({ backend: screen.backend("android") });

      test(`spaces the letters of ${words}, more at larger text and alike across the border`, async ({
        page,
      }) => {
        await visit(page, screen, "android");
        const label = page.getByText(words, { exact: true }).first();

        await expect(label).toHaveCSS("letter-spacing", `${String(spacing)}px`);
        await growTextTo(page, LARGEST_TEXT_SCALE);
        await expect(label).toHaveCSS(
          "letter-spacing",
          `${String(spacing * LARGEST_TEXT_SCALE)}px`,
        );
      });
    });
  }

  for (const name of SETTINGS_SCREENS) {
    const screen = screenNamed(name);

    test.describe(`the screen of ${name}`, () => {
      test.use({ backend: screen.backend("android") });

      for (const scale of TEXT_SCALES) {
        test(`looks alike once its window is a phone's, at ${String(scale)} times the text`, async ({
          page,
        }) => {
          await visit(page, screen, "android");
          await growTextTo(page, scale);
          const beside = await wordsIn(page);
          await page.setViewportSize(PHONE);

          expect(beside.length).toBeGreaterThan(2);
          await expect
            .poll(async () => differing(beside, await wordsIn(page)))
            .toEqual([]);
        });
      }

      test("looks alike once its window is a phone's, read right to left", async ({
        page,
      }) => {
        await readRightToLeft(page);
        await visit(page, screen, "android");
        const beside = await wordsIn(page);

        await expect(page.locator("main")).toHaveCSS("direction", "rtl");
        expect(await widthSpilled(page)).toBeLessThanOrEqual(0);
        await page.setViewportSize(PHONE);
        await expect
          .poll(async () => differing(beside, await wordsIn(page)))
          .toEqual([]);
      });
    });

    test.describe(`the screen of ${name} at Android's largest font`, () => {
      test.use({ backend: withFontScale(screen.backend("android")) });

      test("keeps to its window", async ({ page, isMobile }) => {
        test.skip(
          !isMobile,
          "only a mobile Chromium zooms the type as Android does",
        );
        await visit(page, screen, "android");
        await growAndroidFontTo(page, LARGEST_ANDROID_FONT);

        expect(await widthSpilled(page)).toBeLessThanOrEqual(0);
      });
    });
  }
});
