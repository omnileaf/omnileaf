import type { Page } from "@playwright/test";

/** Narrows DejaVu Sans, which a computer without the phone's own font falls back to, to about that font's width. */
const STAND_IN_FONT = `
  @font-face { font-family: "Stand-in"; src: local("DejaVu Sans"); size-adjust: 91%; }
  :root, body { --font-ui: "Stand-in" !important; font-family: "Stand-in" !important; }
`;

export async function drawInTheStandIn(page: Page): Promise<void> {
  await page.addStyleTag({ content: STAND_IN_FONT });
  await page.evaluate(() => document.fonts.ready);
}
