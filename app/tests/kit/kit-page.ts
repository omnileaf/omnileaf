import { expect, type Page, test } from "@playwright/test";

import { androidArtworkInPlace } from "../browser/fixtures.ts";

export const KIT_THEMES = ["light", "dark"] as const;

export type KitTheme = (typeof KIT_THEMES)[number];

function kitPageFor(platform: string, settings: readonly string[]): string {
  return `/kit?${[`platform=${platform}`, ...settings].join("&")}`;
}

export function kitPageOf(...settings: string[]): string {
  return kitPageFor(test.info().project.name, settings);
}

export async function openKitPageFor(
  page: Page,
  platform: string,
  theme: KitTheme,
  settings: readonly string[] = [],
): Promise<void> {
  await page.goto(kitPageFor(platform, [`theme=${theme}`, ...settings]));
  const series = page.getByRole("list", { name: "Series" });
  await series.scrollIntoViewIfNeeded();
  await expect(series.locator('[aria-checked="true"]')).not.toHaveCount(0);
  await androidArtworkInPlace(page);
}

export async function openKitPage(page: Page, theme: KitTheme): Promise<void> {
  await openKitPageFor(page, test.info().project.name, theme);
}
