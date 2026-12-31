import type { Page } from "@playwright/test";

import { boxOf, expect, settle, test } from "./fixtures.ts";
import {
  BAR,
  OPENED_ON,
  openIn,
  positionIn,
  readInParts,
  statusIn,
} from "./reader-panel-bar.ts";

const VIEWS = {
  "Guided panels": { view: "reader_guided_panels", part: "panel" },
  "Split spread": { view: "reader_split_spread", part: "half" },
} as const;
const DIRECTIONS = {
  "left to right": {
    direction: "leftToRight",
    onward: "right",
    names: ["Previous page", "Next"],
  },
  "right to left": {
    direction: "rightToLeft",
    onward: "left",
    names: ["Next", "Previous page"],
  },
} as const;

interface Arrow {
  readonly name: string | null;
  readonly points: "left" | "right" | "nowhere";
}

/** Both arrows in the order the keyboard and a screen reader meet them, with the way each one's drawing points. */
async function arrowsIn(page: Page): Promise<Arrow[]> {
  return page.locator(BAR).evaluate((bar) =>
    [...bar.querySelectorAll("button[aria-label]")].map((button) => {
      const points = (["left", "right"] as const).find(
        (side) =>
          button.querySelector(
            `[data-icon="chevron-${side}"], .lucide-chevron-${side}`,
          ) !== null,
      );
      return {
        name: button.getAttribute("aria-label"),
        points: points ?? "nowhere",
      };
    }),
  );
}

/** Checks the page as well as the part, since the page before also ends on part 2 of 2. */
async function expectPart(page: Page, part: number): Promise<void> {
  await expect(statusIn(page)).toHaveText(
    new RegExp(`^(?:Panel|Half) ${String(part)} of 2$`, "u"),
  );
  await expect(positionIn(page)).toContainText(String(OPENED_ON));
}

/** Presses the page itself beside its left or right edge, clear of the bar at its foot. */
async function pressPageEdge(
  page: Page,
  side: "left" | "right",
  hasTouch: boolean,
): Promise<void> {
  const box = await boxOf(page.locator("[data-tap-zones]"));
  const x = box.x + box.width * (side === "left" ? 0.05 : 0.95);
  const y = box.y + box.height / 2;
  await (hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
}

for (const [name, { view, part }] of Object.entries(VIEWS)) {
  for (const [order, { direction, onward, names }] of Object.entries(
    DIRECTIONS,
  )) {
    test.describe(`${name} in a book read ${order}`, { tag: "@native" }, () => {
      test.use({ backend: readInParts(view, direction) });
      const back = onward === "left" ? "right" : "left";

      test("points each arrow outwards, the way its side of the page goes", async ({
        page,
      }) => {
        await openIn(page, view);
        const bar = page.locator(BAR);
        await settle(bar);
        await expectPart(page, 1);

        expect(await arrowsIn(page)).toEqual(
          names.map((arrow, index) => ({
            name: arrow === "Next" ? `Next ${part}` : arrow,
            points: index === 0 ? "left" : "right",
          })),
        );
        const arrows = bar.locator("button[aria-label]");
        const left = await boxOf(arrows.first());
        const right = await boxOf(arrows.last());
        const status = await boxOf(statusIn(page));
        expect(left.x + left.width).toBeLessThanOrEqual(status.x);
        expect(right.x).toBeGreaterThanOrEqual(status.x + status.width);
      });

      test("turns the same way by its arrows, the page's edges and the arrow keys", async ({
        page,
        hasTouch,
      }) => {
        await openIn(page, view);
        const bar = page.locator(BAR);
        await settle(bar);
        const arrows = bar.locator("button[aria-label]");
        const at = { left: arrows.first(), right: arrows.last() };
        const keys = { left: "ArrowLeft", right: "ArrowRight" } as const;
        await expectPart(page, 1);

        await at[onward].click();
        await expectPart(page, 2);
        await at[back].click();
        await expectPart(page, 1);

        await pressPageEdge(page, onward, hasTouch);
        await expectPart(page, 2);
        await pressPageEdge(page, back, hasTouch);
        await expectPart(page, 1);

        await page.keyboard.press(keys[onward]);
        await expectPart(page, 2);
        await page.keyboard.press(keys[back]);
        await expectPart(page, 1);

        await at[onward].press("Enter");
        await expectPart(page, 2);
        await expect(at[onward]).toBeFocused();
        await at[onward].press("Escape");
        await expect(bar).toHaveCount(0);
      });
    });
  }
}
