import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  NOT_STARTED,
  openLongStrip,
  pressControl,
  readerBackend,
  servePages,
  tallStripBackend,
} from "./reader-book.ts";
import {
  ReaderChoice,
  showReadingSettingsTab,
} from "./reading-settings-tabs.ts";

const SHARED_KEY = "omnileaf.readerSettings.all";
const SERIES_KEY = `omnileaf.readerSettings.series.${BOOK_SERIES_ID}`;
const LIGHT_ON = { isOn: true, brightness: 50, warmth: 30 };
const SCREENS = [
  { name: "a phone", viewport: { width: 412, height: 915 } },
  { name: "a small phone", viewport: { width: 320, height: 640 } },
  { name: "a phone on its side", viewport: { width: 844, height: 390 } },
  { name: "a tablet", viewport: { width: 820, height: 1180 } },
] as const;

const settings = (page: Page): Locator =>
  page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
const lightSwitch = (page: Page): Locator =>
  settings(page).getByRole("switch", { name: "Light", exact: true });
const brightness = (page: Page): Locator =>
  settings(page).getByRole("slider", { name: "Brightness" });
const warmth = (page: Page): Locator =>
  settings(page).getByRole("slider", { name: "Warmth" });
const lightOnThePage = (page: Page): Locator =>
  page.locator(".bg-reader-warmth");

/** Reads a slider, which is a range input in the sheet and an element of its own beside the page. */
function valueOf(slider: Locator): Promise<string | null> {
  return slider.evaluate((element) =>
    element instanceof HTMLInputElement
      ? element.value
      : element.getAttribute("aria-valuenow"),
  );
}

async function openSettings(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await showReadingSettingsTab(page, "Page");
}

function lightIn(text: string | null): unknown {
  const stored: unknown = JSON.parse(text ?? "{}");
  return typeof stored === "object" && stored !== null && "light" in stored
    ? stored.light
    : undefined;
}

async function storedLights(
  page: Page,
): Promise<{ shared: unknown; series: unknown }> {
  const stored = await page.evaluate(
    ({ sharedKey, seriesKey }) => ({
      shared: localStorage.getItem(sharedKey),
      series: localStorage.getItem(seriesKey),
    }),
    { sharedKey: SHARED_KEY, seriesKey: SERIES_KEY },
  );
  return { shared: lightIn(stored.shared), series: lightIn(stored.series) };
}

test.describe(
  "the light in Android's reading settings for a long strip",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's reading settings");
    });

    for (const { name, viewport } of SCREENS) {
      test.describe(`on ${name}`, () => {
        test.use({ viewport, backend: tallStripBackend(DEFAULT_BACKEND) });

        test("turns the light off and on above Brightness and Warmth, which keep their values", async ({
          page,
        }) => {
          await openLongStrip(page, {
            [SHARED_KEY]: JSON.stringify({ light: LIGHT_ON }),
          });
          await openSettings(page);
          await lightSwitch(page).scrollIntoViewIfNeeded();
          await expect(lightSwitch(page)).toBeChecked();
          await expect(lightOnThePage(page)).toHaveCount(1);
          const row = await boxOf(lightSwitch(page));
          expect(row.y + row.height).toBeLessThanOrEqual(
            (await boxOf(brightness(page))).y,
          );
          expect((await boxOf(brightness(page))).y).toBeLessThan(
            (await boxOf(warmth(page))).y,
          );

          await lightSwitch(page).tap();
          await expect(lightSwitch(page)).not.toBeChecked();
          await expect(lightOnThePage(page)).toHaveCount(0);
          expect(await valueOf(brightness(page))).toBe("50");
          expect(await valueOf(warmth(page))).toBe("30");

          await lightSwitch(page).tap();
          await expect(lightSwitch(page)).toBeChecked();
          await expect(lightOnThePage(page)).toHaveCount(1);
          expect(await accessibilityViolations(page)).toEqual([]);
        });

        test("fits at the largest text", async ({ page }) => {
          await setTextScale(page, LARGEST_TEXT_SCALE);
          await openLongStrip(page);
          await openSettings(page);
          await lightSwitch(page).scrollIntoViewIfNeeded();
          await expect(lightSwitch(page)).toBeInViewport({ ratio: 1 });
          await lightSwitch(page).tap();
          await expect(lightSwitch(page)).toBeChecked();
          await warmth(page).scrollIntoViewIfNeeded();

          await expect(warmth(page)).toBeInViewport({ ratio: 1 });
          const panel = await boxOf(settings(page));
          for (const control of [lightSwitch, brightness, warmth]) {
            const { x, width } = await boxOf(control(page));
            expect(x).toBeGreaterThanOrEqual(panel.x);
            expect(x + width).toBeLessThanOrEqual(panel.x + panel.width);
          }
          expect(await accessibilityViolations(page)).toEqual([]);
        });
      });
    }

    for (const { name, viewport } of SCREENS.filter(
      ({ viewport: { width, height } }) => width < height,
    )) {
      test.describe(`on ${name}`, () => {
        test.use({ viewport, backend: tallStripBackend(DEFAULT_BACKEND) });

        test("leaves the settings no wider than the sheet at the largest text", async ({
          page,
        }) => {
          await setTextScale(page, LARGEST_TEXT_SCALE);
          await openLongStrip(page);
          await openSettings(page);
          await warmth(page).scrollIntoViewIfNeeded();

          expect(await sidewaysOverflow(page)).toEqual([]);
        });
      });
    }

    test.describe("in a long strip", () => {
      test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

      for (const { name, slider } of [
        { name: "Brightness", slider: brightness },
        { name: "Warmth", slider: warmth },
      ]) {
        test(`is on once ${name} has turned the light on`, async ({ page }) => {
          await openLongStrip(page);
          await openSettings(page);
          await expect(lightSwitch(page)).not.toBeChecked();
          await slider(page).fill("60");

          await expect(lightSwitch(page)).toBeChecked();
          await expect(lightOnThePage(page)).toHaveCount(1);
        });
      }

      test("tints the strip by Warmth, and not once the light is off", async ({
        page,
      }) => {
        await openLongStrip(page);
        await openSettings(page);
        await warmth(page).fill("0");
        await expect(lightOnThePage(page)).toHaveCSS("opacity", "0");
        await warmth(page).fill("100");
        await expect
          .poll(() =>
            lightOnThePage(page).evaluate((tint) =>
              Number(getComputedStyle(tint).opacity),
            ),
          )
          .toBeGreaterThan(0);

        await lightSwitch(page).tap();

        await expect(lightOnThePage(page)).toHaveCount(0);
      });

      for (const scope of ["This series", "All series"] as const) {
        test(`is saved with the sliders for ${scope}`, async ({ page }) => {
          await openLongStrip(page, {
            [SHARED_KEY]: JSON.stringify({ light: LIGHT_ON }),
          });
          await openSettings(page);
          await new ReaderChoice(settings(page), { field: "Apply to" }).choose(
            scope,
          );
          await lightSwitch(page).scrollIntoViewIfNeeded();
          await lightSwitch(page).tap();
          await expect(lightSwitch(page)).not.toBeChecked();

          const off = { ...LIGHT_ON, isOn: false };
          expect(await storedLights(page)).toEqual(
            scope === "All series"
              ? { shared: off, series: undefined }
              : { shared: LIGHT_ON, series: off },
          );
        });
      }
    });

    test.describe("in a book of pages", () => {
      test.use({ backend: readerBackend(DEFAULT_BACKEND, NOT_STARTED) });

      test("leaves the light to its button in the bottom bar", async ({
        page,
      }) => {
        await page.addInitScript(() => {
          localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
        });
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        await expect(
          page
            .getByRole("group", { name: "Quick settings" })
            .getByRole("button", { name: "Light" }),
        ).toBeAttached();
        await openSettings(page);

        await expect(brightness(page)).toHaveCount(1);
        await expect(lightSwitch(page)).toHaveCount(0);
      });
    });
  },
);
