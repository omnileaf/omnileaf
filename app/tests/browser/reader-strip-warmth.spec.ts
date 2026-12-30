import type { Page } from "@playwright/test";

import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";
import {
  openLongStrip,
  pressControl,
  tallStripBackend,
} from "./reader-book.ts";
import { showReadingSettingsTab } from "./reading-settings-tabs.ts";

test.use({ backend: tallStripBackend(DEFAULT_BACKEND) });

function tintOf(page: Page): Promise<number> {
  return page
    .locator(".bg-reader-warmth")
    .evaluate((tint) => Number(getComputedStyle(tint).opacity));
}

test(
  "changes the warmth of a long strip from its own settings",
  { tag: "@native" },
  async ({ page }) => {
    await openLongStrip(page, {
      "omnileaf.readerSettings.all": JSON.stringify({
        light: { isOn: true, brightness: 100, warmth: 40 },
      }),
    });
    await expect.poll(() => tintOf(page)).toBeGreaterThan(0);
    await pressControl(
      page.getByRole("button", { name: "Reading settings", exact: true }),
    );
    await showReadingSettingsTab(page, "Page");
    const warmth = page.getByRole("slider", { name: "Warmth" });
    await warmth.scrollIntoViewIfNeeded();

    await warmth.press("Home");
    await expect.poll(() => tintOf(page)).toBe(0);
    await warmth.press("End");
    await expect.poll(() => tintOf(page)).toBeGreaterThan(0);

    expect(await accessibilityViolations(page)).toEqual([]);
  },
);
