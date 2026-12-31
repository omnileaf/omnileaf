import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { handOn, type Point } from "./touch-finger.ts";

const FINGERS = [
  { name: "first", id: 1, at: { x: 60, y: 60 } },
  { name: "second", id: 2, at: { x: 260, y: 60 } },
] as const;
const ACROSS_PX = 30;

declare global {
  interface Window {
    heardOfFingers?: string[];
  }
}

function movedAcross({ x, y }: Point): Point {
  return { x: x + ACROSS_PX, y };
}

async function openTwoPlaces(page: Page): Promise<void> {
  await page.setContent(
    FINGERS.map(
      ({ name, at }) =>
        `<div id="${name}" style="position: fixed; left: ${String(at.x - 50)}px; top: ${String(at.y - 50)}px; width: 100px; height: 100px; touch-action: none"></div>`,
    ).join(""),
  );
  await page.evaluate(() => {
    const heard: string[] = [];
    window.heardOfFingers = heard;
    for (const type of ["pointermove", "pointerup", "pointercancel"]) {
      window.addEventListener(type, ({ target }) => {
        heard.push(`${type} ${target instanceof Element ? target.id : ""}`);
      });
    }
  });
}

function heardSoFar(page: Page): Promise<string[]> {
  return page.evaluate(() => window.heardOfFingers?.splice(0) ?? []);
}

test.beforeEach(() => {
  test.skip(test.info().project.use.hasTouch !== true, "fingers on a page");
});

for (const [lifted, left] of [FINGERS, FINGERS.toReversed()]) {
  test(
    `lifts the ${lifted.name} of two fingers and leaves the other one down`,
    { tag: "@native" },
    async ({ page, browserName }) => {
      await openTwoPlaces(page);
      const hand = await handOn(page, browserName);
      await hand.down(FINGERS[0].id, FINGERS[0].at);
      await hand.down(FINGERS[1].id, FINGERS[1].at);
      expect(await heardSoFar(page)).toEqual([]);

      await hand.up(lifted.id);
      await expect
        .poll(() => heardSoFar(page))
        .toEqual([`pointerup ${lifted.name}`]);

      await hand.move(left.id, movedAcross(left.at));
      await expect
        .poll(() => heardSoFar(page))
        .toEqual([`pointermove ${left.name}`]);

      await hand.up(left.id);
      await expect
        .poll(() => heardSoFar(page))
        .toEqual([`pointerup ${left.name}`]);
    },
  );
}
