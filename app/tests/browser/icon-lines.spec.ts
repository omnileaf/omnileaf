import { expect, test } from "./fixtures.ts";
import { iconsOffTheirLine } from "./icon-lines.ts";

const SVG_ICON = `<svg style="block-size: 24px; inline-size: 24px"></svg>`;
const ANDROID_ICON = `<span data-icon="folder" style="display: block; block-size: 24px; inline-size: 24px"></span>`;

for (const [kind, icon] of [
  ["a line", SVG_ICON],
  ["an Android", ANDROID_ICON],
] as const) {
  function rowHolding(alignment: "center" | "end"): string {
    return `<div style="display: flex; gap: 8px; align-items: ${alignment}; font: 16px/60px sans-serif">${icon}<span>Folder A</span></div>`;
  }

  test(`names ${kind} icon off its text's line`, async ({ page }) => {
    await page.setContent(rowHolding("end"));

    expect(await iconsOffTheirLine(page)).toEqual([
      expect.stringContaining("the icon before “Folder A” sits"),
    ]);
  });

  test(`passes ${kind} icon centred on its text`, async ({ page }) => {
    await page.setContent(rowHolding("center"));

    expect(await iconsOffTheirLine(page)).toEqual([]);
  });
}
