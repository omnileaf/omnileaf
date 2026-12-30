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
] as const;

const settings = (page: Page): Locator =>
  page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
const lightSwitch = (page: Page): Locator =>
  settings(page).getByRole("switch", { name: "Light", exact: true });
const brightness = (page: Page): Locator =>
  settings(page).getByRole("slider", { name: "Brightness" });
const lightOnThePage = (page: Page): Locator =>
  page.locator(".bg-reader-warmth");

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
  "the Light switch in an Android phone's settings for a long strip",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's reading settings");
    });

    for (const { name, viewport } of SCREENS) {
      test.describe(`on ${name}`, () => {
        test.use({ viewport, backend: tallStripBackend(DEFAULT_BACKEND) });

        test("turns the light off and on above Brightness, which keeps its value", async ({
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

          await lightSwitch(page).tap();
          await expect(lightSwitch(page)).not.toBeChecked();
          await expect(lightOnThePage(page)).toHaveCount(0);
          await expect(brightness(page)).toHaveValue("50");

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
          expect(await sidewaysOverflow(page)).toEqual([]);
          expect(await accessibilityViolations(page)).toEqual([]);
        });
      });
    }

    test.describe("in a long strip", () => {
      test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

      test("is on once Brightness has turned the light on", async ({
        page,
      }) => {
        await openLongStrip(page);
        await openSettings(page);
        await expect(lightSwitch(page)).not.toBeChecked();
        await brightness(page).fill("60");

        await expect(lightSwitch(page)).toBeChecked();
        await expect(lightOnThePage(page)).toHaveCount(1);
      });

      for (const scope of ["This series", "All series"] as const) {
        test(`is saved with the slider for ${scope}, Warmth and all`, async ({
          page,
        }) => {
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
