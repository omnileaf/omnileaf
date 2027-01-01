import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  openLongStrip,
  pressControl,
  tallStripBackend,
} from "./reader-book.ts";
import {
  showReadingSettingsTab,
  sliderValue,
} from "./reading-settings-tabs.ts";

test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

const LIGHT_ON = { isOn: true, brightness: 60, warmth: 40 };

const tint = (page: Page): Locator => page.locator(".bg-reader-warmth");
const lightSwitch = (page: Page): Locator =>
  page.getByRole("switch", { name: "Light", exact: true });
const slider = (page: Page, name: "Brightness" | "Warmth"): Locator =>
  page.getByRole("slider", { name, exact: true });

function tintOf(page: Page): Promise<number> {
  return tint(page).evaluate((drawn) =>
    Number(getComputedStyle(drawn).opacity),
  );
}

async function openLightSettings(
  page: Page,
  light: typeof LIGHT_ON,
): Promise<void> {
  await openLongStrip(page, {
    "omnileaf.readerSettings.all": JSON.stringify({ light }),
  });
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  await showReadingSettingsTab(page, "Page");
  await slider(page, "Warmth").scrollIntoViewIfNeeded();
}

async function expectTheSwitchToKeepTheValues(page: Page): Promise<void> {
  await openLightSettings(page, LIGHT_ON);
  await expect(lightSwitch(page)).toBeChecked();
  await expect(tint(page)).toHaveCount(1);
  const row = await boxOf(lightSwitch(page));
  expect(row.y + row.height).toBeLessThanOrEqual(
    (await boxOf(slider(page, "Brightness"))).y,
  );

  await lightSwitch(page).click();
  await expect(lightSwitch(page)).not.toBeChecked();
  await expect(tint(page)).toHaveCount(0);
  expect(await sliderValue(slider(page, "Brightness"))).toBe("60");
  expect(await sliderValue(slider(page, "Warmth"))).toBe("40");
  expect(await accessibilityViolations(page)).toEqual([]);

  await lightSwitch(page).click();
  await expect(lightSwitch(page)).toBeChecked();
  await expect(tint(page)).toHaveCount(1);
  expect(await sliderValue(slider(page, "Brightness"))).toBe("60");
  expect(await sliderValue(slider(page, "Warmth"))).toBe("40");
}

test.describe(
  "the light in a long strip's reading settings",
  { tag: "@native" },
  () => {
    test("changes the strip's warmth", async ({ page }) => {
      await openLightSettings(page, LIGHT_ON);
      const warmth = slider(page, "Warmth");

      await warmth.press("Home");
      await expect.poll(() => tintOf(page)).toBe(0);
      await warmth.press("End");
      await expect.poll(() => tintOf(page)).toBeGreaterThan(0);

      expect(await accessibilityViolations(page)).toEqual([]);
    });

    test("turns off and on above its sliders, which keep their values", async ({
      page,
    }) => {
      await expectTheSwitchToKeepTheValues(page);
    });

    for (const name of ["Brightness", "Warmth"] as const) {
      test(`is on once ${name} has turned it on`, async ({ page }) => {
        await openLightSettings(page, { ...LIGHT_ON, isOn: false });
        await expect(lightSwitch(page)).not.toBeChecked();

        await slider(page, name).press("ArrowRight");

        await expect(lightSwitch(page)).toBeChecked();
        await expect(tint(page)).toHaveCount(1);
      });
    }
  },
);

for (const { device, platform, viewport } of [
  {
    device: "an iPad",
    platform: "ios",
    viewport: { width: 834, height: 1194 },
  },
  {
    device: "a Mac",
    platform: "macos",
    viewport: { width: 1280, height: 800 },
  },
  {
    device: "Windows",
    platform: "windows",
    viewport: { width: 1280, height: 800 },
  },
] as const) {
  test.describe(`the light in a long strip's reading settings on ${device}`, () => {
    test.use({ platform, viewport });

    test("turns off and on above its sliders, which keep their values", async ({
      page,
    }) => {
      await expectTheSwitchToKeepTheValues(page);
    });
  });
}
