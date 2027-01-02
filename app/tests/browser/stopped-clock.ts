import type { Page } from "@playwright/test";

const FAR_AHEAD_MS = 10_000;
const MOMENT_HAS_PASSED = "Cannot fast-forward to the past";

async function moveAheadAndStop(page: Page, aheadMs: number): Promise<void> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + aheadMs);
}

/** Moves the page's installed clock ahead and stops it there, so a timer already running may end on the way. A machine so slow that the moment has passed by then stops the clock where it is, and it is moved ahead from there. */
export async function stopTheClock(
  page: Page,
  aheadMs = FAR_AHEAD_MS,
): Promise<void> {
  try {
    await moveAheadAndStop(page, aheadMs);
  } catch (error) {
    if (!(
      error instanceof Error && error.message.includes(MOMENT_HAS_PASSED)
    )) {
      throw error;
    }
    await moveAheadAndStop(page, aheadMs);
  }
}
