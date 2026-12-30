import type { Page } from "@playwright/test";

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

function rowsWith(name: string): string {
  return `<span data-icon="${name}" style="position: absolute; inset-inline-start: 0; block-size: 24px; inline-size: 24px"></span><span id="words" style="margin-inline-start: 32px">Folder A</span>`;
}

async function showIconBelowItsLine(
  page: Page,
  row: string,
  below: number,
): Promise<void> {
  await page.setContent(
    `<style>body { font: 16px/60px sans-serif; margin: 0 }</style>${row}`,
  );
  await page.evaluate((below) => {
    document.documentElement.dataset.platform = "android";
    const icon = document.querySelector<HTMLElement>("[data-icon]");
    const words = document.querySelector("#words");
    if (icon === null || words === null) {
      throw new Error("the row did not come");
    }
    const line = words.getBoundingClientRect();
    icon.style.insetBlockStart = `${String(line.top + line.height / 2 - 12 + below)}px`;
  }, below);
}

const DRAWN_BELOW_ON_PHONES = [
  {
    icon: "an alert's icon",
    px: 2,
    row: `<div data-slot="alert">${rowsWith("triangle-alert")}</div>`,
  },
  {
    icon: "a file in the folder guide's tree",
    px: 2.5,
    row: `<ul data-slot="folder-guide-tree" style="padding: 0">${rowsWith("file")}</ul>`,
  },
  {
    icon: "the information icon of a footnote",
    px: 2,
    row: `<p style="margin: 0">${rowsWith("info")}</p>`,
  },
  {
    icon: "the shield of a footnote",
    px: 2,
    row: `<p style="margin: 0">${rowsWith("shield-check")}</p>`,
  },
];

test.describe("on an Android phone", () => {
  test.use({ viewport: { width: 412, height: 915 } });

  for (const { icon, px, row } of DRAWN_BELOW_ON_PHONES) {
    test(`passes ${icon} where the designs draw it, and names it 1px away`, async ({
      page,
    }) => {
      await showIconBelowItsLine(page, row, px);
      expect(await iconsOffTheirLine(page)).toEqual([]);

      for (const moved of [-1, 1]) {
        await showIconBelowItsLine(page, row, px + moved);
        expect(await iconsOffTheirLine(page)).toHaveLength(1);
      }
    });
  }
});

test.describe("on an Android tablet", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const { icon, px, row } of DRAWN_BELOW_ON_PHONES) {
    test(`names ${icon} where only the phone designs draw it`, async ({
      page,
    }) => {
      await showIconBelowItsLine(page, row, px);

      expect(await iconsOffTheirLine(page)).toHaveLength(1);
    });
  }
});
