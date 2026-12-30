import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  settle,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { stopTheClock } from "./stopped-clock.ts";
import { type Finger, fingerOn } from "./touch-finger.ts";

const UNDO_WINDOW_MS = 10_000;
const HELD_LONG_MS = 30_000;
const TOUCHED_AFTER_MS = 6_000;
const LIFT_MARGIN_MS = 1_000;
const WOBBLE_PX = 5;
const WOBBLE_MS = 30;
const PAUSED_AHEAD_MS = 1_000;

function backendOn(platform: Platform) {
  return {
    ...DEFAULT_BACKEND,
    ...onPlatform(platform).backend,
    libraryTags: () => [{ name: "Letters", seriesCount: 1 }],
    removeLibraryTag: () => [],
  };
}

function notice(page: Page): Locator {
  return page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Letters deleted" });
}

function staying(page: Page): Locator {
  return page
    .locator("[data-sonner-toast][data-removed='false']")
    .filter({ hasText: "Letters deleted" });
}

async function showUndo(page: Page): Promise<Locator> {
  await page.clock.install();
  await page.goto("/settings/library/tags");
  await page
    .getByRole("button", { name: "Delete Letters" })
    .dispatchEvent("click");
  const shown = notice(page);
  await expect(shown).toBeVisible();
  await settle(shown);
  return shown;
}

async function wordsOf(shown: Locator) {
  const { x, y, height } = await boxOf(shown.getByText("Letters deleted"));
  return { x: x + height, y: y + height / 2 };
}

async function fingerOnWords(
  page: Page,
  browserName: string,
  shown: Locator,
): Promise<Finger> {
  return fingerOn(page, browserName, await wordsOf(shown), { steps: 1 });
}

async function tapWords(page: Page, shown: Locator): Promise<void> {
  const { x, y } = await wordsOf(shown);
  await page.touchscreen.tap(x, y);
}

for (const platform of ["ios", "android"] as const) {
  test.describe(`a notice touched on ${platform}`, { tag: "@native" }, () => {
    testOnlyInItsWebview(platform);
    test.skip(({ hasTouch }) => !hasTouch, "a finger touches it");
    test.use({ backend: backendOn(platform) });

    test("stays while the finger rests on it, then has its whole time again", async ({
      page,
      browserName,
    }) => {
      const shown = await showUndo(page);
      await stopTheClock(page, TOUCHED_AFTER_MS);
      const finger = await fingerOnWords(page, browserName, shown);

      await page.clock.runFor(HELD_LONG_MS);
      await expect(staying(page)).toHaveCount(1);
      await finger.release();
      await page.clock.runFor(UNDO_WINDOW_MS - LIFT_MARGIN_MS);
      await expect(staying(page)).toHaveCount(1);
      await page.clock.runFor(2 * LIFT_MARGIN_MS);

      await expect(staying(page)).toHaveCount(0);
    });

    test("goes by itself once tapped", async ({ page }) => {
      const shown = await showUndo(page);
      await stopTheClock(page, TOUCHED_AFTER_MS);

      await tapWords(page, shown);
      await page.clock.runFor(UNDO_WINDOW_MS - LIFT_MARGIN_MS);
      await expect(staying(page)).toHaveCount(1);
      await page.clock.runFor(2 * LIFT_MARGIN_MS);

      await expect(staying(page)).toHaveCount(0);
    });

    test("stays though the finger wobbles as it taps", async ({
      page,
      browserName,
    }) => {
      const shown = await showUndo(page);
      await stopTheClock(page, PAUSED_AHEAD_MS);
      const finger = await fingerOnWords(page, browserName, shown);

      await finger.to(0, platform === "ios" ? -WOBBLE_PX : WOBBLE_PX);
      await page.clock.runFor(WOBBLE_MS);
      await finger.release();

      await expect(shown).toHaveAttribute("data-swiping", "false");
      await expect(staying(page)).toHaveCount(1);
    });

    test("stays while something focuses its Undo without a pointer, as a screen reader does", async ({
      page,
    }) => {
      const shown = await showUndo(page);

      await shown.getByRole("button", { name: "Undo" }).evaluate((undo) => {
        undo.focus();
      });
      await page.clock.runFor(HELD_LONG_MS);

      await expect(staying(page)).toHaveCount(1);
    });

    test("stays once a screen reader focuses it after a tap", async ({
      page,
    }) => {
      const shown = await showUndo(page);
      await tapWords(page, shown);

      await shown.evaluate((toast) => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        toast.focus();
      });
      await expect(shown).toBeFocused();
      await page.clock.runFor(HELD_LONG_MS);

      await expect(staying(page)).toHaveCount(1);
    });

    test("stays while a mouse points at it", async ({ page }) => {
      const shown = await showUndo(page);
      const { x, y } = await wordsOf(shown);

      await page.mouse.move(x, y);
      await page.mouse.move(x + 1, y);
      await page.clock.runFor(HELD_LONG_MS);
      await expect(staying(page)).toHaveCount(1);
      await page.mouse.move(0, 0);
      await page.clock.runFor(UNDO_WINDOW_MS);

      await expect(staying(page)).toHaveCount(0);
    });
  });
}

for (const platform of ["linux", "macos", "windows"] as const) {
  test.describe(`a notice pressed on ${platform}`, () => {
    testOnlyInItsWebview(platform);
    test.skip(({ hasTouch }) => hasTouch, "a mouse presses it");
    test.use({ backend: backendOn(platform) });

    test("stays while the mouse is over it, and goes once it has left", async ({
      page,
    }) => {
      await page.clock.install();
      await page.goto("/settings/library/tags");
      await page.getByRole("button", { name: "Delete Letters" }).click();
      const words = page.getByText("Letters deleted");
      await expect(words).toBeVisible();
      await settle(page.locator("body"));
      const { x, y, height } = await boxOf(words);

      await page.mouse.move(x + height, y + height / 2);
      await page.mouse.move(x + height + 1, y + height / 2);
      await page.clock.runFor(HELD_LONG_MS);
      await expect(words).toBeVisible();
      await page.mouse.move(0, 0);
      await page.clock.runFor(2 * UNDO_WINDOW_MS);

      await expect(words).toHaveCount(0);
    });
  });
}
