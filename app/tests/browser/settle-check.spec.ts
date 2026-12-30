import type { Locator, Page } from "@playwright/test";

import { expect, settle, test } from "./fixtures.ts";

const HELD_IN_STARTING_STYLE_MS = 4000;
const NO_FRAME_FOR_MS = 8000;
const NEVER_ENDING_SLIDE_S = 3600;

async function showSheet(page: Page): Promise<Locator> {
  await page.setContent(`
    <html lang="en">
      <head>
        <title>Settle</title>
        <style>
          #sheet { transition: translate ${String(NEVER_ENDING_SLIDE_S)}s linear; }
          #sheet[data-starting-style] { translate: 0 100%; }
        </style>
      </head>
      <body>
        <div id="sheet" role="dialog" aria-label="Sheet" data-starting-style>Sheet</div>
      </body>
    </html>
  `);
  return page.getByRole("dialog", { name: "Sheet" });
}

async function expectAtRest(sheet: Locator): Promise<void> {
  expect(
    await sheet.evaluate((element) => ({
      animations: element.getAnimations().length,
      translate: getComputedStyle(element).translate,
    })),
  ).toEqual({ animations: 0, translate: "none" });
}

test("finishes a slide that starts only once the grace period is over", async ({
  page,
}) => {
  const sheet = await showSheet(page);
  await sheet.evaluate((element, heldMs) => {
    setTimeout(() => {
      element.removeAttribute("data-starting-style");
    }, heldMs);
  }, HELD_IN_STARTING_STYLE_MS);

  await settle(sheet);

  await expectAtRest(sheet);
});

test("waits for the frame a slide starts in, however long the browser takes to draw it", async ({
  page,
}) => {
  const sheet = await showSheet(page);
  await sheet.evaluate((element, heldMs) => {
    const drawn = new Promise((resolve) => {
      setTimeout(resolve, heldMs);
    });
    const nextFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      void drawn.then(() => nextFrame(callback));
      return 0;
    };
    requestAnimationFrame(() => {
      element.removeAttribute("data-starting-style");
    });
  }, NO_FRAME_FOR_MS);

  await settle(sheet);

  await expectAtRest(sheet);
});
