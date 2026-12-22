import type { Page } from "@playwright/test";

const FAR_AHEAD_MS = 10_000;

/** Moves the page's installed clock ahead and stops it there, so a timer already running may end on the way. */
export async function stopTheClock(
  page: Page,
  aheadMs = FAR_AHEAD_MS,
): Promise<void> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + aheadMs);
}
