import type { Page } from "@playwright/test";

import {
  accessibilityViolations,
  expect,
  LARGEST_TEXT_SCALE,
  targetOf,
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

const PHONE = { width: 390, height: 844 } as const;
const FORMS = [
  { held: "a tablet on its side", viewport: { width: 1280, height: 800 } },
  { held: "a phone on its side", viewport: { width: 844, height: 390 } },
  { held: "an upright tablet", viewport: { width: 800, height: 1280 } },
] as const;
const SECTIONS = ["empty library", "empty history", "browse"] as const;
const COVERS_MIN_WIDTH = 1200;
const NAMES = [
  ...SECTIONS,
  "search results",
  "search in an empty library",
  "search with long series titles",
  "creator",
  "creator with a long name and long series titles",
  "a file Omnileaf can't open",
  "missing book",
  "missing page",
  "library a newer Omnileaf wrote",
  "library that couldn't be opened",
] as const;
const SECTION_TITLE = "h1";
const WORDS_UNDER_COVERS = '[data-slot="list-cover"] + *';
const SCHEMES = ["light", "dark"] as const;
const LEAST_TARGET = 48;
const NAVIGATION_BAR = 48;
const LARGEST_ANDROID_FONT = 200;

function screenNamed(name: string): Screen {
  const found = SCREENS.find((screen) => screen.name === name);
  if (found === undefined) {
    throw new Error(`no screen named ${name}`);
  }
  return found;
}

/** The look of a notice's words, its button and the notice itself. */
function noticeLook(page: Page): Promise<readonly string[]> {
  return page.locator("[data-sonner-toast]").evaluate((notice) =>
    [...notice.querySelectorAll<HTMLElement>("p, button, div")]
      .filter((part) => part.checkVisibility())
      .map((part) => {
        const look = getComputedStyle(part);
        return [
          part.tagName,
          look.color,
          look.backgroundColor,
          look.borderRadius,
          look.fontSize,
          look.fontWeight,
          look.minBlockSize,
        ].join(" ");
      }),
  );
}

testOnlyInItsWebview("android");

for (const { held, viewport } of FORMS) {
  test.describe(`on ${held}`, { tag: "@native" }, () => {
    test.use({ platform: "android", viewport });

    for (const name of NAMES) {
      const screen = screenNamed(name);
      const apart = SECTIONS.some((section) => section === name)
        ? SECTION_TITLE
        : viewport.width >= COVERS_MIN_WIDTH
          ? WORDS_UNDER_COVERS
          : undefined;

      test.describe(`the screen of ${name}`, () => {
        test.use({ backend: screen.backend("android") });

        for (const scale of [1, LARGEST_TEXT_SCALE]) {
          test(`has the phone's type and buttons, at ${String(scale)} times the text`, async ({
            page,
          }) => {
            await visit(page, screen, "android");
            await growTextTo(page, scale);
            const wide = await wordsIn(page, apart);

            expect(await widthSpilled(page)).toBeLessThanOrEqual(0);
            await page.setViewportSize(PHONE);
            expect(wide.length).toBeGreaterThan(1);
            await expect
              .poll(async () => differing(wide, await wordsIn(page, apart)))
              .toEqual([]);
          });
        }

        test("keeps to its window, read right to left", async ({ page }) => {
          await readRightToLeft(page);
          await visit(page, screen, "android");

          await expect(page.locator("main")).toHaveCSS("direction", "rtl");
          expect(await widthSpilled(page)).toBeLessThanOrEqual(0);
        });

        for (const colorScheme of SCHEMES) {
          test(`passes the accessibility checks in the ${colorScheme} theme`, async ({
            page,
          }) => {
            await page.emulateMedia({ colorScheme });
            await visit(page, screen, "android");

            expect(await accessibilityViolations(page)).toEqual([]);
          });
        }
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

    test.describe("the foot of Search", () => {
      const screen = screenNamed("search results");
      test.use({ backend: screen.backend("android") });

      test("names no keys and ends clear of the navigation bar", async ({
        page,
      }) => {
        await visit(page, screen, "android");
        await page.evaluate((height) => {
          document.documentElement.style.setProperty(
            "--spacing-safe-bottom",
            `${String(height)}px`,
          );
        }, NAVIGATION_BAR);
        const results = page.getByRole("list", { name: "Series found" });
        const lastResult = results.getByRole("listitem").last();

        await expect(page.locator("main footer")).toHaveCount(0);
        await expect
          .poll(async () => {
            await page.locator("main").evaluate((main) => {
              main.scrollTop = main.scrollHeight;
            });
            const box = await lastResult.boundingBox();
            return box === null ? undefined : box.y + box.height;
          })
          .toBeLessThanOrEqual(viewport.height - NAVIGATION_BAR);
      });

      test("still moves with the arrows, opens with Enter and answers Ctrl K", async ({
        page,
      }) => {
        await visit(page, screen, "android");
        const field = page.getByRole("searchbox", {
          name: "Search your library",
        });
        const quickOpen = page.getByRole("dialog", { name: "Quick open" });
        const first = page
          .getByRole("list", { name: "Series found" })
          .getByRole("link")
          .first();

        await field.press("Control+k");
        await expect(quickOpen).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(quickOpen).toBeHidden();
        await field.press("ArrowDown");
        await expect(first).toBeFocused();
        await page.keyboard.press("Enter");

        await expect(page).toHaveURL(/\/series\//u);
      });
    });

    test.describe("a warning", () => {
      const screen = screenNamed("warning toast");
      test.use({ backend: screen.backend("android") });

      test("is the phone's snackbar", async ({ page }) => {
        await visit(page, screen, "android");
        const wide = await noticeLook(page);

        expect(wide.length).toBeGreaterThan(3);
        await page.setViewportSize(PHONE);
        await expect.poll(() => noticeLook(page)).toEqual(wide);
      });

      test("leaves its button room for a finger", async ({ page }) => {
        await visit(page, screen, "android");
        const button = page
          .locator("[data-sonner-toast]")
          .getByRole("button")
          .first();

        expect((await targetOf(button)).height).toBeGreaterThanOrEqual(
          LEAST_TARGET,
        );
      });
    });

    test.describe("a folder that looks empty", () => {
      const screen = screenNamed("library with a folder that looks empty");
      test.use({ backend: screen.backend("android") });

      test("offers its folder with the phone's button", async ({ page }) => {
        await visit(page, screen, "android");
        const show = page
          .getByRole("button", { name: /^Show the folder/ })
          .first();

        await expect(show).toHaveCSS("font-weight", "500");
        expect((await show.boundingBox())?.height).toBe(40);
        expect((await targetOf(show)).height).toBeGreaterThanOrEqual(
          LEAST_TARGET,
        );
      });
    });
  });
}
