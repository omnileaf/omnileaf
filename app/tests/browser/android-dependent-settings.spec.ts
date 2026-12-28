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
  settle,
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
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  markStripSeen,
  NOT_STARTED,
  pressControl,
  readerBook,
  servePages,
  tallStripBook,
  waitForTheBook,
} from "./reader-book.ts";
import {
  ReaderChoice,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";

const SETTINGS_REVEAL = "dependent-settings-reveal";
const STRIP_MODE = `omnileaf.readingDirection.${BOOK_SERIES_ID}`;
const MY_PACE_S = 20;
const PART_CLOSED_MS = 60;
const ALMOST_ENDED_MS = 382.99;
const PHONE = { width: 390, height: 844 };
const WIDER = { width: 844, height: 390 };

let lock: AppLock = NEW_APP_LOCK;
let isStrip = false;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    openBook: () =>
      isStrip ? tallStripBook(MY_PACE_S) : readerBook(NOT_STARTED),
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

async function holdRevealAt(page: Page, ms: number): Promise<void> {
  await page.evaluate(
    ({ id, at }) => {
      for (const motion of document.getAnimations()) {
        if (motion.id === id) {
          motion.currentTime = at;
        }
      }
    },
    { id: SETTINGS_REVEAL, at: ms },
  );
}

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
      isStrip = false;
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
            from: expect.objectContaining({
              blockSize: "0px",
              overflowY: "clip",
            }),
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
            to: expect.objectContaining({
              blockSize: "0px",
              overflowY: "clip",
            }),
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
      await holdRevealAt(page, PART_CLOSED_MS);
      await lockSwitch(page).click();
      await expect
        .poll(() => playedMotions(page, SETTINGS_REVEAL))
        .toHaveLength(2);
      const [, reopened] = await playedMotions(page, SETTINGS_REVEAL);
      const from = Number.parseFloat(reopened?.from.blockSize ?? "");
      const to = Number.parseFloat(reopened?.to.blockSize ?? "");
      expect(from).toBeGreaterThan(0);
      expect(from).toBeLessThan(to);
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

    test("draw the rule above them to both edges of the screen while they open", async ({
      page,
    }) => {
      await notePlayedMotions(page, { held: true });
      await page.goto("/settings/privacy/app-lock");
      await lockSwitch(page).click();
      await expect
        .poll(() => playedMotions(page, SETTINGS_REVEAL))
        .toHaveLength(1);
      await holdRevealAt(page, PART_CLOSED_MS);
      const panel = page.locator("[data-dependent-settings]");
      await expect(panel).toHaveCSS("overflow-y", "clip");
      await expect(panel).toHaveCSS("overflow-x", "visible");
    });

    test("keep the focus when the window grows past a phone's width", async ({
      page,
    }) => {
      lock = { ...lock, isOn: true };
      await page.goto("/settings/privacy/app-lock");
      const choice = page.getByRole("radio", { name: "After 5 minutes" });
      await choice.focus();
      await expect(choice).toBeFocused();
      await page.setViewportSize(WIDER);
      await expect(page.getByRole("radiogroup")).toBeVisible();
      await framesPassed(page);
      await expect(choice).toBeFocused();
      await page.setViewportSize(PHONE);
      await framesPassed(page);
      await expect(choice).toBeFocused();
    });

    test.describe("in the reader's own sheet", () => {
      const sheet = (page: Page) =>
        page.getByRole("dialog", { name: "Reading settings" });

      const useDefault = (page: Page) =>
        sheet(page).getByRole("button", { name: /^Use the default/ });

      async function chooseZones(page: Page, zones: string): Promise<void> {
        await sheet(page).getByRole("combobox", { name: "Tap zones" }).click();
        await page.getByRole("option", { name: zones }).click();
        await expect(
          page.getByRole("listbox", { includeHidden: true }),
        ).toHaveCount(0);
      }

      async function openSheet(page: Page, still: string): Promise<void> {
        await page.addInitScript(
          ({ key, group }) => {
            localStorage.setItem(key, group);
          },
          { key: ANIMATIONS_PREFERENCE_KEY, group: still },
        );
        await markStripSeen(page, isStrip ? { [STRIP_MODE]: "longStrip" } : {});
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        await waitForTheBook(page);
        await pressControl(
          page.getByRole("button", { name: "Reading settings", exact: true }),
        );
        await settle(sheet(page));
        await showReadingSettingsTab(page, "Controls");
      }

      for (const [still, plays] of [
        ["reader", false],
        ["navigation", true],
      ] as const) {
        test(
          plays
            ? "open with only Navigation off"
            : "show at once with Reader controls off",
          async ({ page }) => {
            await notePlayedMotions(page);
            await openSheet(page, still);
            await chooseZones(page, "Custom");
            await expect(
              page.getByRole("combobox", { name: "Middle" }),
            ).toBeVisible();
            await framesPassed(page);
            const played = await playedMotions(page, SETTINGS_REVEAL);
            expect(played.length > 0).toBe(plays);
          },
        );
      }

      for (const [still, plays] of [
        ["reader", false],
        ["navigation", true],
      ] as const) {
        test(`${plays ? "open" : "show at once"} under Auto scroll's speed with only ${still} still`, async ({
          page,
        }) => {
          isStrip = true;
          const speed = new ReaderChoice(sheet(page), { field: "Speed" });
          await notePlayedMotions(page);
          await openSheet(page, still);
          await forgetPlayedMotions(page);
          await speed.choose("My pace");
          await expect(useDefault(page)).toHaveCount(0);
          await forgetPlayedMotions(page);
          await speed.choose("Set speed");
          await expect(useDefault(page)).toBeVisible();
          await framesPassed(page);
          const played = await playedMotions(page, SETTINGS_REVEAL);
          expect(played.length > 0).toBe(plays);
        });
      }

      test("move what is under them from where it was, and back, without a jump", async ({
        page,
      }) => {
        await notePlayedMotions(page, { held: true });
        await openSheet(page, "");
        await chooseZones(page, "Left hand");
        await finishHeldMotions(page, SETTINGS_REVEAL);
        await framesPassed(page);
        const preview = sheet(page).getByRole("list", {
          name: "Tap zone preview",
        });
        const zones = sheet(page).getByRole("combobox", { name: "Tap zones" });
        const top = async () =>
          (await boxOf(preview)).y - (await boxOf(zones)).y;
        const closed = await top();

        await chooseZones(page, "Custom");
        expect(await top()).toBeCloseTo(closed, 0);
        await finishHeldMotions(page, SETTINGS_REVEAL);
        await framesPassed(page);
        expect(await top()).toBeGreaterThan(closed);

        await chooseZones(page, "Left hand");
        await holdRevealAt(page, ALMOST_ENDED_MS);
        expect(await top()).toBeCloseTo(closed, 0);
        await finishHeldMotions(page, SETTINGS_REVEAL);
        await framesPassed(page);
        expect(await top()).toBeCloseTo(closed, 0);
      });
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
