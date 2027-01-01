import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { readerCodeOn } from "./reader-code.ts";

const DRAW_AGAIN = "test:draw-again";

/** Keeps the page from being given a frame, as before its first drawing, until the returned function is called. */
async function holdFrames(page: Page): Promise<() => Promise<void>> {
  await page.addInitScript((drawAgain) => {
    const frame = window.requestAnimationFrame.bind(window);
    const held: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (run) => held.push(run);
    window.addEventListener(
      drawAgain,
      () => {
        window.requestAnimationFrame = frame;
        for (const run of held) {
          frame(run);
        }
      },
      { once: true },
    );
  }, DRAW_AGAIN);
  return () =>
    page.evaluate((drawAgain) => {
      window.dispatchEvent(new Event(drawAgain));
    }, DRAW_AGAIN);
}

test(
  "fetches the reader's code ahead at once, and on Android once a screen is drawn",
  { tag: "@native" },
  async ({ page, platform }) => {
    const { code, reader } = await readerCodeOn(page);
    const missing = () => reader.filter((file) => !code.asked.has(file));
    const draw = await holdFrames(page);

    await page.goto("/settings/about");
    await expect(
      page.getByRole("heading", { level: 1, name: "About" }),
    ).toBeAttached();

    if (platform === "android") {
      expect(missing()).toHaveLength(1);
      await draw();
    }
    await expect.poll(missing).toEqual([]);
  },
);
