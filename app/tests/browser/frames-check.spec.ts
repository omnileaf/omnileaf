import type { Page } from "@playwright/test";

import { expect, framesPassed, test } from "./fixtures.ts";

const PAUSE_AHEAD_MS = 1000;
const TWO_FRAMES_MS = 40;
const ROUNDS = 20;

/** Scrolls a box, which the page hears of only as the browser draws its next frame, whatever the clock does. */
async function scrollABox(page: Page): Promise<void> {
  await page.evaluate(() => {
    const box = document.querySelector("#box") ?? document.body;
    delete document.documentElement.dataset.drawn;
    box.addEventListener(
      "scroll",
      () => {
        document.documentElement.dataset.drawn = "";
      },
      { once: true },
    );
    box.scrollTop = box.scrollTop === 0 ? 4 : 0;
  });
}

test(
  "waits for a drawn frame, however fast a held clock hands out its own",
  { tag: "@native" },
  async ({ page }) => {
    await page.clock.install();
    await page.setContent(`
      <html lang="en">
        <head><title>Frames</title></head>
        <body>
          <div id="box" style="block-size: 1px; overflow-y: scroll">
            <div style="block-size: 9px"></div>
          </div>
        </body>
      </html>
    `);
    await page.clock.pauseAt(Date.now() + PAUSE_AHEAD_MS);

    for (let round = 0; round < ROUNDS; round += 1) {
      await scrollABox(page);
      await Promise.all([framesPassed(page), page.clock.runFor(TWO_FRAMES_MS)]);

      expect(await page.locator("html").getAttribute("data-drawn")).toBe("");
    }
  },
);
