import { expect, type Locator, type Page } from "@playwright/test";

import { stopTheClock } from "./stopped-clock.ts";

export const TOOLBAR_TUCKS_MS = 3500;

export function bar(page: Page): Locator {
  return page
    .getByRole("region", { name: "Auto scroll" })
    .or(page.getByRole("toolbar", { name: "Auto scroll" }));
}

/** Holds the clock from before it starts, so its toolbar's time and its scrolling count from the start. */
export async function startAutoScroll(page: Page): Promise<void> {
  const show = page.getByRole("button", { name: "Show the controls" });
  await show.waitFor();
  await stopTheClock(page);
  await show.click();
  await page.getByRole("button", { name: "Start auto scroll" }).click();
  await expect(bar(page)).toBeVisible();
}

export async function isFocusInsideTheBar(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const focused = document.activeElement;
    return [...document.querySelectorAll("section")].some(
      (section) =>
        section.querySelector("h2")?.textContent.trim() === "Auto scroll" &&
        focused !== null &&
        section.contains(focused),
    );
  });
}

export async function scrollTopOf(page: Page): Promise<number> {
  return page.locator("[data-strip]").evaluate((element) => element.scrollTop);
}
