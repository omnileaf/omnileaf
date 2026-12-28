import { expect, test } from "vitest";

import { FingerSpeed, PageGlide } from "./page-glide";

/** What Android scrolls after a flick at 1,000 px a second, which takes it 555 ms. */
const REACH_PX = 194;
const GLIDE_OVER_MS = 700;

function speedOf(
  points: readonly (readonly [at: number, x: number, y: number])[],
  liftedAt: number,
): { x: number; y: number } {
  const finger = new FingerSpeed();
  points.forEach(([at, x, y], index) => {
    if (index === 0) {
      finger.landed({ at, x, y });
    } else {
      finger.moved({ at, x, y });
    }
  });
  return finger.liftedAt(liftedAt);
}

test("measures a flick over the last part of its way", () => {
  const speed = speedOf(
    [
      [0, 100, 100],
      [30, 100, 100],
      [50, 100, 110],
      [80, 85, 140],
      [100, 75, 160],
    ],
    104,
  );

  expect(speed).toEqual({ x: -500, y: 1_000 });
});

test("measures a flick the browser reports in one move", () => {
  const speed = speedOf(
    [
      [0, 100, 100],
      [20, 100, 130],
    ],
    30,
  );

  expect(speed).toEqual({ x: 0, y: 1_500 });
});

test("forgets how a finger moved before it held still", () => {
  const speed = speedOf(
    [
      [0, 100, 100],
      [10, 100, 180],
      [300, 100, 181],
      [310, 101, 181],
    ],
    312,
  );

  expect(speed).toEqual({ x: 100, y: 0 });
});

test("finds no speed in a tap or in a finger that held still before it lifted", () => {
  const speeds = [
    speedOf([[0, 100, 100]], 60),
    speedOf(
      [
        [0, 100, 100],
        [20, 100, 160],
      ],
      70,
    ),
  ];

  expect(speeds).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]);
});

test("glides against the finger as far as Android would, in whole pixels", async () => {
  let panned = 0;
  let frames = 0;

  await new Promise<void>((rested) => {
    new PageGlide().start({ x: 0, y: 1_000 }, ({ x, y }) => {
      frames += 1;
      const isPageReady = frames > 2;
      const used = { x: 0, y: isPageReady ? Math.trunc(y) : 0 };
      panned += used.y;
      return { x: Math.trunc(x), y: used.y };
    });
    setTimeout(rested, GLIDE_OVER_MS);
  });

  expect(panned).toBeLessThan(0);
  expect(Math.abs(panned + REACH_PX)).toBeLessThanOrEqual(1);
});
