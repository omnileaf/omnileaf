import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import { NEW_APP_LOCK } from "../../src/lib/app-lock/app-lock.ts";
import type { AppLock } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  test,
} from "./fixtures.ts";
import {
  ANDROID_FAST_SPATIAL_MS,
  easingOf,
  finishHeldMotions,
  forgetPlayedMotions,
  notePlayedMotions,
  playedMotions,
} from "./played-motion.ts";

const SETTINGS_REVEAL = "dependent-settings-reveal";

let lock: AppLock = NEW_APP_LOCK;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appLock: () => lock,
    turnAppLockOn: () => {
      lock = { ...lock, isOn: true };
      return "turnedOn";
    },
    turnAppLockOff: () => {
      lock = { ...lock, isOn: false };
      return null;
    },
  } satisfies FakeBackend,
});

function lockSwitch(page: Page): Locator {
  return page.getByRole("switch", { name: "Lock Omnileaf" });
}

function lockAfter(page: Page): Locator {
  return page.getByText("Start app lock", { exact: true });
}

function tapZones(page: Page): Locator {
  return page.getByRole("button", { name: /^Tap zones/ });
}

test.describe(
  "settings that depend on another on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android phones' motion");
      lock = NEW_APP_LOCK;
    });

    test("open under their setting on the fast spatial spring, the switch staying where it is", async ({
      page,
    }) => {
      await notePlayedMotions(page, { held: true });
      await page.goto("/settings/privacy/app-lock");
      const before = await boxOf(lockSwitch(page));
      await lockSwitch(page).click();
      await expect
        .poll(() => playedMotions(page, SETTINGS_REVEAL))
        .toEqual([
          expect.objectContaining({
            ms: ANDROID_FAST_SPATIAL_MS,
            easing: await easingOf(page, "fast-spatial"),
            from: { blockSize: "0px", overflow: "clip" },
          }),
        ]);
      expect(await boxOf(lockSwitch(page))).toEqual(before);

      await finishHeldMotions(page, SETTINGS_REVEAL);
      await expect(lockAfter(page)).toBeVisible();
      expect(await boxOf(lockSwitch(page))).toEqual(before);
    });

    test("close the same way, then leave the page", async ({ page }) => {
      lock = { ...lock, isOn: true };
      await notePlayedMotions(page, { held: true });
      await page.goto("/settings/privacy/app-lock");
      await expect(lockAfter(page)).toBeVisible();
      expect(await playedMotions(page, SETTINGS_REVEAL)).toEqual([]);

      await lockSwitch(page).click();
      await expect
        .poll(() => playedMotions(page, SETTINGS_REVEAL))
        .toEqual([
          expect.objectContaining({
            ms: ANDROID_FAST_SPATIAL_MS,
            to: { blockSize: "0px", overflow: "clip" },
          }),
        ]);
      await expect(lockAfter(page)).toHaveCount(1);
      await expect(
        page.locator("[inert]", { has: lockAfter(page) }),
      ).toHaveCount(1);
      await finishHeldMotions(page, SETTINGS_REVEAL);
      await expect(lockAfter(page)).toHaveCount(0);
    });

    test("open under Tap zones when Custom is chosen", async ({ page }) => {
      await notePlayedMotions(page);
      await page.goto("/settings/reading");
      await tapZones(page).click();
      await forgetPlayedMotions(page);
      await page.getByRole("radio", { name: "Custom" }).click();
      await expect
        .poll(() => playedMotions(page, SETTINGS_REVEAL))
        .not.toHaveLength(0);
      await expect(
        page.getByRole("list", { name: "Tap zone preview" }),
      ).toBeVisible();
    });

    test("open again after closing, and from part way through closing", async ({
      page,
    }) => {
      lock = { ...lock, isOn: true };
      await notePlayedMotions(page, { held: true });
      await page.goto("/settings/privacy/app-lock");
      await lockSwitch(page).click();
      await expect
        .poll(() => playedMotions(page, SETTINGS_REVEAL))
        .toHaveLength(1);
      await lockSwitch(page).click();
      await expect
        .poll(() => playedMotions(page, SETTINGS_REVEAL))
        .toHaveLength(2);
      const [, reopened] = await playedMotions(page, SETTINGS_REVEAL);
      expect(reopened?.from.blockSize).toBe(reopened?.to.blockSize);
      await finishHeldMotions(page, SETTINGS_REVEAL);

      await lockSwitch(page).click();
      await expect
        .poll(() => playedMotions(page, SETTINGS_REVEAL))
        .toHaveLength(3);
      await finishHeldMotions(page, SETTINGS_REVEAL);
      await expect(lockAfter(page)).toHaveCount(0);
      await lockSwitch(page).click();
      await expect
        .poll(() => playedMotions(page, SETTINGS_REVEAL))
        .toHaveLength(4);
      await finishHeldMotions(page, SETTINGS_REVEAL);
      await expect(lockAfter(page)).toBeVisible();
    });

    for (const [name, hold] of [
      [
        "under reduced motion",
        (page: Page) => page.emulateMedia({ reducedMotion: "reduce" }),
      ],
      [
        "with Navigation off",
        (page: Page) =>
          page.addInitScript((key) => {
            localStorage.setItem(key, "navigation");
          }, ANIMATIONS_PREFERENCE_KEY),
      ],
    ] as const) {
      test(`show and go at once ${name}`, async ({ page }) => {
        await hold(page);
        await notePlayedMotions(page);
        await page.goto("/settings/privacy/app-lock");
        await lockSwitch(page).click();
        await expect(lockAfter(page)).toBeVisible();
        await lockSwitch(page).click();
        await expect(lockAfter(page)).toHaveCount(0);
        await framesPassed(page);
        expect(await playedMotions(page, SETTINGS_REVEAL)).toEqual([]);
      });
    }
  },
);
