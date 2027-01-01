import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  openLongStrip,
  pressControl,
  readerBackend,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";
import {
  showReadingSettingsTab,
  sliderValue,
} from "./reading-settings-tabs.ts";
import { handOn, type Point } from "./touch-finger.ts";

const FIRST = 1;
const SECOND = 2;
const LIGHT = { isOn: true, brightness: 80, warmth: 20 };
const SLIDERS = [
  {
    name: "the page slider",
    backend: readerBackend(DEFAULT_BACKEND),
    open: openBook,
  },
  {
    name: "a long strip's page slider",
    backend: tallStripBackend(DEFAULT_BACKEND),
    open: openStrip,
  },
  {
    name: "the light's brightness",
    backend: tallStripBackend(DEFAULT_BACKEND),
    open: openBrightness,
  },
] as const;

function pageSlider(page: Page): Locator {
  return page.getByRole("slider", { name: "Page", exact: true });
}

async function openBook(page: Page): Promise<Locator> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(pageSlider(page)).toBeVisible();
  return pageSlider(page);
}

async function openStrip(page: Page): Promise<Locator> {
  await openLongStrip(page);
  return pageSlider(page);
}

async function openBrightness(page: Page): Promise<Locator> {
  await openLongStrip(page, {
    "omnileaf.readerSettings.all": JSON.stringify({ light: LIGHT }),
  });
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await showReadingSettingsTab(page, "Page");
  const slider = page
    .locator("[data-reader-settings]")
    .getByRole("slider", { name: "Brightness" });
  await slider.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  return slider;
}

function track(slider: Locator): Locator {
  return slider.locator("xpath=ancestor-or-self::*[@data-slider-root][1]");
}

async function spotsOn(slider: Locator): Promise<(along: number) => Point> {
  const { x, y, width, height } = await boxOf(track(slider));
  const isUpright =
    (await track(slider).getAttribute("data-orientation")) === "vertical";
  return (along) =>
    isUpright
      ? { x: x + width / 2, y: y + height * along }
      : { x: x + width * along, y: y + height / 2 };
}

test.describe("two fingers on one slider", { tag: "@native" }, () => {
  test.skip(({ hasTouch }) => !hasTouch, "fingers");

  for (const { name, backend, open } of SLIDERS) {
    test.describe(name, () => {
      test.use({ backend });

      test("leaves the value with the finger that came first until it lifts", async ({
        page,
        browserName,
      }) => {
        const slider = await open(page);
        await settle(page.locator("body"));
        const spot = await spotsOn(slider);
        const value = async (): Promise<number> => {
          await framesPassed(page);
          return Number(await sliderValue(slider));
        };
        const hand = await handOn(page, browserName);
        const untouched = await value();

        await hand.down(FIRST, spot(0.3));
        await hand.move(FIRST, spot(0.4));
        const held = await value();
        expect(held).not.toBe(untouched);

        await hand.down(SECOND, spot(0.8));
        expect(await value()).toBe(held);
        await hand.move(SECOND, spot(0.9));
        expect(await value()).toBe(held);

        await hand.up(SECOND);
        await hand.move(FIRST, spot(0.6));
        const moved = await value();
        expect(moved).toBeGreaterThan(held);

        await hand.down(SECOND, spot(0.1));
        await hand.up(FIRST);
        await expect.poll(value).toBe(moved);
        await hand.move(SECOND, spot(0.2));
        expect(await value()).toBe(moved);
        await hand.up(SECOND);
        expect(await value()).toBe(moved);
      });
    });
  }
});
