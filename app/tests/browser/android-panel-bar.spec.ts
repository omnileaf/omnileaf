import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  pixelAt,
  screenshotPixels,
  setTextScale,
  settle,
  test,
} from "./fixtures.ts";
import { BAR, openIn, readInParts } from "./reader-panel-bar.ts";

const SCREENS = {
  "a phone": { width: 412, height: 892 },
  "a phone on its side": { width: 892, height: 412 },
  "a tablet": { width: 800, height: 1280 },
  "a tablet on its side": { width: 1280, height: 800 },
} as const;
const TEXT_SCALES = [1, 1.3, LARGEST_TEXT_SCALE] as const;
const VIEWS = {
  "Guided panels": "reader_guided_panels",
  "Split spread": "reader_split_spread",
} as const;
const ARROW_ACROSS = 48;
const ARROW_INK = { width: 8, height: 14 };
const BAR_CORNER = "10px";
const ROOM_AROUND_INK = 24;
const NO_SHADOW = /^(?:none|(?:rgba\(0, 0, 0, 0\)[^r]*)+)$/u;

interface Arrow {
  readonly icon: string | null;
  readonly width: number;
  readonly height: number;
  readonly corner: number;
}

/** Each arrow's drawn corner, which the browser keeps to half the button when a larger one is asked for. */
async function arrowsIn(page: Page): Promise<Arrow[]> {
  return page.locator(BAR).evaluate((bar) =>
    [...bar.querySelectorAll("button[aria-label]")].map((button) => {
      const { width, height } = button.getBoundingClientRect();
      return {
        icon:
          button.querySelector("[data-icon]")?.getAttribute("data-icon") ??
          null,
        width,
        height,
        corner: Math.min(
          Number.parseFloat(getComputedStyle(button).borderTopLeftRadius),
          height / 2,
        ),
      };
    }),
  );
}

/** How far the arrow's own ink reaches, read from the picture since the icon's box is larger than its drawing. */
async function inkOf(
  page: Page,
  button: Locator,
): Promise<{ width: number; height: number }> {
  const box = await boxOf(button);
  const pixels = await screenshotPixels(page, {
    x: box.x + (box.width - ROOM_AROUND_INK) / 2,
    y: box.y + (box.height - ROOM_AROUND_INK) / 2,
    width: ROOM_AROUND_INK,
    height: ROOM_AROUND_INK,
  });
  const behind = pixelAt(pixels, 0, 0);
  const distances = Array.from(
    { length: pixels.width * pixels.height },
    (_, index) =>
      pixelAt(
        pixels,
        index % pixels.width,
        Math.floor(index / pixels.width),
      ).reduce(
        (sum, channel, at) => sum + Math.abs(channel - (behind[at] ?? 0)),
        0,
      ),
  );
  const strongest = Math.max(...distances);
  const inked = distances.flatMap((distance, index) =>
    distance > strongest / 2 ? [index] : [],
  );
  const columns = inked.map((index) => index % pixels.width);
  const rows = inked.map((index) => Math.floor(index / pixels.width));
  const scale = pixels.width / ROOM_AROUND_INK;
  return {
    width: (Math.max(...columns) - Math.min(...columns) + 1) / scale,
    height: (Math.max(...rows) - Math.min(...rows) + 1) / scale,
  };
}

test.describe("the panel bar on Android", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's own arrows");
  });

  for (const [name, view] of Object.entries(VIEWS)) {
    for (const [screen, size] of Object.entries(SCREENS)) {
      test.describe(`${name} on ${screen}`, () => {
        test.use({ backend: readInParts(view) });

        for (const scale of TEXT_SCALES) {
          test(`draws round arrows on a flat bar with text at ${String(scale)}`, async ({
            page,
          }) => {
            await page.setViewportSize(size);
            await setTextScale(page, scale);
            await openIn(page, view);
            const bar = page.locator(BAR);
            await settle(bar);

            const arrows = await arrowsIn(page);
            expect(arrows).toEqual(
              ["chevron-left", "chevron-right"].map((icon) => ({
                icon,
                width: ARROW_ACROSS,
                height: ARROW_ACROSS,
                corner: ARROW_ACROSS / 2,
              })),
            );
            for (const button of await bar
              .locator("button[aria-label]")
              .all()) {
              const ink = await inkOf(page, button);
              expect(ink.width).toBeCloseTo(ARROW_INK.width, 0);
              expect(ink.height).toBeCloseTo(ARROW_INK.height, 0);
            }
            await expect(bar).toHaveCSS("border-radius", BAR_CORNER);
            await expect(bar).toHaveCSS("box-shadow", NO_SHADOW);
          });
        }
      });
    }
  }

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`in a book read from right to left, ${colorScheme}`, () => {
      test.use({
        colorScheme,
        backend: readInParts("reader_guided_panels", "rightToLeft"),
      });

      test("points the arrows the other way on the same flat bar", async ({
        page,
      }) => {
        await openIn(page, "reader_guided_panels");
        const bar = page.locator(BAR);
        await settle(bar);

        const arrows = await arrowsIn(page);
        expect(arrows.map(({ icon, corner }) => [icon, corner])).toEqual([
          ["chevron-right", ARROW_ACROSS / 2],
          ["chevron-left", ARROW_ACROSS / 2],
        ]);
        await expect(bar).toHaveCSS("border-radius", BAR_CORNER);
        await expect(bar).toHaveCSS("box-shadow", NO_SHADOW);
      });
    });
  }
});
