import { expect, test } from "@playwright/test";

import { stopTheClock } from "./stopped-clock";

test("stops the clock when asked for a moment that has passed by the time the page hears of it", async ({
  page,
}) => {
  await page.clock.install();

  await stopTheClock(page, 0);

  const stoppedAt = await page.evaluate(() => Date.now());
  await expect(page.locator("body")).toBeAttached();
  expect(await page.evaluate(() => Date.now())).toBe(stoppedAt);
});
