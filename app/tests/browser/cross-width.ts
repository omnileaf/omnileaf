import { expect, type Locator, type Page } from "@playwright/test";

export const WIDE_WINDOW = { width: 1024, height: 800 };
export const NARROW_WINDOW = { width: 500, height: 800 };

/** Resizes the window and waits until what was shown has been drawn anew. */
export async function crossTo(
  page: Page,
  size: { width: number; height: number },
  shown: Locator,
): Promise<void> {
  const before = await shown.elementHandle();
  await page.setViewportSize(size);
  await expect
    .poll(() => before.evaluate((element) => element.isConnected))
    .toBe(false);
}
