import type { Page } from "@playwright/test";

import { framesPassed } from "./fixtures.ts";

/** Narrows DejaVu Sans, which a computer without the phone's own font falls back to, to about that font's width. */
const STAND_IN_FONT = `
  @font-face { font-family: "Stand-in"; src: local("DejaVu Sans"); size-adjust: 91%; }
  :root, body { --font-ui: "Stand-in" !important; font-family: "Stand-in" !important; }
`;

export async function drawInTheStandIn(page: Page): Promise<void> {
  await page.addStyleTag({ content: STAND_IN_FONT });
  await page.evaluate(() => document.fonts.ready);
}

/** Draws the test language's brackets, which Linux's own font lacks, in one face at every weight, since a fallback's bold can be narrower than its medium. */
const TEST_BRACKETS_FONT = `
  @font-face { font-family: "Geist"; src: local("DejaVu Sans"); font-weight: 100 900; unicode-range: U+27E6-27E7; }
`;

export async function drawTestBracketsInOneWeight(page: Page): Promise<void> {
  await page.addStyleTag({ content: TEST_BRACKETS_FONT });
  await framesPassed(page);
  await page.evaluate(() => document.fonts.ready);
}
