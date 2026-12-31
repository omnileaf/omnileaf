import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { textClippedUnmarked } from "./text-fit.ts";

const CUT_OFF = [
  "“Page 1” is cut off at the bottom of a box that hides its overflow",
];

async function showBarBelowTheScreen(page: Page, look: string): Promise<void> {
  await page.setContent(`
    <html lang="en">
      <head><title>Text cut off</title></head>
      <body style="margin: 0">
        <main style="position: relative; overflow: hidden; block-size: 200px">
          <div style="position: absolute; inset-block-end: 0; translate: 0 100%; ${look}">
            <p>Page 1</p>
          </div>
        </main>
      </body>
    </html>
  `);
}

for (const look of ["", "opacity: 0.1"]) {
  test(`names text cut off where it can be seen, ${look || "whole"}`, async ({
    page,
  }) => {
    await showBarBelowTheScreen(page, look);

    expect(await textClippedUnmarked(page)).toEqual(CUT_OFF);
  });
}

for (const look of ["opacity: 0", "visibility: hidden"]) {
  test(`says nothing of text nobody can see, ${look}`, async ({ page }) => {
    await showBarBelowTheScreen(page, look);

    expect(await textClippedUnmarked(page)).toEqual([]);
  });
}
