import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import {
  devToolsFinger,
  handOn,
  type Point,
  twoFingersOn,
} from "./touch-finger.ts";

const FINGERS = [
  { name: "first", id: 1, at: { x: 60, y: 60 } },
  { name: "second", id: 2, at: { x: 260, y: 60 } },
] as const;
const ACROSS_PX = 30;
const SLOWED = 0.02;
const WATCHED_FRAMES = 10;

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

/** How fast an animation runs beside the clock, where 1 is its own speed. */
function animationSpeed(page: Page): Promise<number> {
  return page.evaluate(async (frames) => {
    const nextFrame = () =>
      new Promise((drawn) => {
        requestAnimationFrame(drawn);
      });
    const animation = document.body.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 60_000,
    });
    await animation.ready;
    const reached = () => Number(animation.currentTime);
    const from = { played: reached(), at: performance.now() };
    for (let frame = 0; frame < frames; frame += 1) {
      await nextFrame();
    }
    const speed = (reached() - from.played) / (performance.now() - from.at);
    animation.cancel();
    return speed;
  }, WATCHED_FRAMES);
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

for (const { fingers, touch } of [
  {
    fingers: "one finger",
    touch: async (page: Page) => {
      const finger = await devToolsFinger(page, FINGERS[0].at, { steps: 1 });
      await finger.release();
    },
  },
  {
    fingers: "two fingers",
    touch: async (page: Page) => {
      const pair = await twoFingersOn(page, FINGERS[0].at, ACROSS_PX);
      await pair.release();
    },
  },
]) {
  test(`leaves slowed animations slow once ${fingers} lift`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "only Chromium slows a page's animations",
    );
    await openTwoPlaces(page);
    const session = await page.context().newCDPSession(page);
    await session.send("Animation.enable");
    await session.send("Animation.setPlaybackRate", { playbackRate: SLOWED });

    await touch(page);

    expect(await animationSpeed(page)).toBeLessThan(2 * SLOWED);
  });
}
