import { expect, type Page, test } from "@playwright/test";

export const KIT_THEMES = ["light", "dark"] as const;

export type KitTheme = (typeof KIT_THEMES)[number];

export function kitPageOf(...settings: string[]): string {
  const platform = test.info().project.name;
  return `/kit?${[`platform=${platform}`, ...settings].join("&")}`;
}

export async function openKitPage(page: Page, theme: KitTheme): Promise<void> {
  await page.goto(kitPageOf(`theme=${theme}`));
  const series = page.getByRole("list", { name: "Series" });
  await series.scrollIntoViewIfNeeded();
  await expect(series.locator('[aria-checked="true"]')).not.toHaveCount(0);
}
