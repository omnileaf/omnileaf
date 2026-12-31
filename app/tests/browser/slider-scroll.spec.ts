import type { Locator, Page } from "@playwright/test";

import { boxOf, DEFAULT_BACKEND, expect, settle, test } from "./fixtures.ts";
import {
  openLongStrip,
  pressControl,
  tallStripBackend,
} from "./reader-book.ts";
import {
  showReadingSettingsTab,
  sliderValue,
} from "./reading-settings-tabs.ts";
import { devToolsFinger, type Point } from "./touch-finger.ts";

const SHARED_KEY = "omnileaf.readerSettings.all";
const LIGHT_OFF = { isOn: false, brightness: 80, warmth: 20 };
/** The light is at the end of its list, so only a finger moving down has room to scroll. */
const SCROLL_PX = 50;
const SLIDE_PX = 60;
const MOVES = { steps: 8 };
const SCREENS = [
  { name: "a phone", viewport: { width: 412, height: 915 } },
  { name: "an upright tablet", viewport: { width: 820, height: 620 } },
  { name: "a sideways tablet", viewport: { width: 1280, height: 620 } },
] as const;
const LIGHTS = [
  { name: "Brightness", value: "80", at: 0.3 },
  { name: "Warmth", value: "20", at: 0.8 },
] as const;

function settings(page: Page): Locator {
  return page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
}

function lightSwitch(page: Page): Locator {
  return settings(page).getByRole("switch", { name: "Light", exact: true });
}

async function openLight(page: Page): Promise<void> {
  await openLongStrip(page, {
    [SHARED_KEY]: JSON.stringify({ light: LIGHT_OFF }),
  });
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await showReadingSettingsTab(page, "Page");
}

async function placeOn(slider: Locator, along: number): Promise<Point> {
  await slider.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  await settle(settings(slider.page()));
  const { x, y, width, height } = await boxOf(
    slider.locator("xpath=ancestor-or-self::*[@data-slider-root][1]"),
  );
  return { x: x + width * along, y: y + height / 2 };
}

test.describe(
  "a finger on a slider in the reading settings",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform, isMobile }) => {
      test.skip(platform !== "android" || !isMobile, "touches from DevTools");
    });

    for (const { name: screen, viewport } of SCREENS) {
      test.describe(`on ${screen}`, () => {
        test.use({ viewport, backend: tallStripBackend(DEFAULT_BACKEND) });

        for (const { name, value, at } of LIGHTS) {
          const slider = (page: Page): Locator =>
            settings(page).getByRole("slider", { name });

          test(`scrolls past ${name} and leaves the light as it was`, async ({
            page,
          }) => {
            await openLight(page);
            const start = await placeOn(slider(page), at);
            const before = await boxOf(slider(page));

            const finger = await devToolsFinger(page, start, MOVES);
            await finger.to(0, SCROLL_PX);
            await finger.release();

            await expect
              .poll(async () => (await boxOf(slider(page))).y)
              .not.toBe(before.y);
            await expect(lightSwitch(page)).not.toBeChecked();
            expect(await sliderValue(slider(page))).toBe(value);
          });

          test(`leaves ${name} alone when the next finger moves elsewhere`, async ({
            page,
          }) => {
            await openLight(page);
            const start = await placeOn(slider(page), at);
            const scroll = await devToolsFinger(page, start, MOVES);
            await scroll.to(0, SCROLL_PX);
            await scroll.release();
            const heading = await boxOf(
              settings(page).getByRole("heading", { name: "Reading settings" }),
            );

            const next = await devToolsFinger(page, heading, MOVES);
            await next.to(SLIDE_PX);
            await next.release();

            await expect(lightSwitch(page)).not.toBeChecked();
            expect(await sliderValue(slider(page))).toBe(value);
          });

          test(`sets ${name} with a tap`, async ({ page }) => {
            await openLight(page);
            const { x, y } = await placeOn(slider(page), at);

            await page.touchscreen.tap(x, y);

            await expect(lightSwitch(page)).toBeChecked();
            await expect
              .poll(async () => Number(await sliderValue(slider(page))) / 100)
              .toBeCloseTo(at, 1);
          });

          test(`sets ${name} with a sideways drag`, async ({ page }) => {
            await openLight(page);
            const start = await placeOn(slider(page), at);

            const finger = await devToolsFinger(page, start, MOVES);
            await finger.to(at < 0.5 ? SLIDE_PX : -SLIDE_PX);
            const reached = await sliderValue(slider(page));
            await finger.release();

            await expect(lightSwitch(page)).toBeChecked();
            expect(Number(reached)).not.toBe(Number(value));
            expect(await sliderValue(slider(page))).toBe(reached);
          });
        }
      });
    }
  },
);
