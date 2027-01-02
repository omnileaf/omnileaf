import { expect, test } from "vitest";

import type { Placing } from "./cover-placing.ts";
import { CoverTouch, type PlacedPart } from "./cover-touch.ts";

const SIZE = { width: 2000, height: 3000 };
const HALF = { left: 500, top: 750, width: 1000 };
const FRAME = 200;

function touching() {
  const now: { placed: PlacedPart | undefined } = {
    placed: { size: SIZE, placing: HALF },
  };
  const touch = new CoverTouch(
    () => now.placed,
    (placing) => {
      now.placed = { size: SIZE, placing };
    },
  );
  return { touch, placing: () => now.placed?.placing };
}

test("one finger drags the picture along with it", () => {
  const { touch, placing } = touching();

  touch.press(1, { x: 0.5, y: 0.5 });
  touch.move(1, { x: 0.75, y: 0.375 }, FRAME);
  touch.lift(1);

  expect(placing()).toEqual({ left: 250, top: 875, width: 1000 });
});

test("a finger that barely slips brings the spot it tapped to the middle", () => {
  const { touch, placing } = touching();

  touch.press(1, { x: 0.7, y: 0.95 });
  touch.move(1, { x: 0.71, y: 0.95 }, FRAME);
  touch.lift(1);

  expect(placing()?.left).toBeCloseTo(710);
  expect(placing()?.top).toBeCloseTo(950);
});

test("two fingers zoom around the spot between them", () => {
  const { touch, placing } = touching();

  touch.press(1, { x: 0.4, y: 0.75 });
  touch.press(2, { x: 0.6, y: 0.75 });
  touch.move(1, { x: 0.3, y: 0.75 }, FRAME);
  touch.move(2, { x: 0.7, y: 0.75 }, FRAME);
  touch.lift(2);
  touch.lift(1);

  expect(placing()).toEqual({ left: 750, top: 1125, width: 500 });
});

test("the finger left after a pinch goes on from where the picture is", () => {
  const { touch, placing } = touching();
  touch.press(1, { x: 0.4, y: 0.75 });
  touch.press(2, { x: 0.6, y: 0.75 });
  touch.move(2, { x: 0.8, y: 0.75 }, FRAME);
  touch.lift(2);
  const afterPinch = placing();

  touch.move(1, { x: 0.4, y: 0.75 }, FRAME);

  expect(afterPinch).not.toEqual(HALF);
  expect(placing()).toEqual(afterPinch);
});

test("a third finger changes nothing", () => {
  const { touch, placing } = touching();
  touch.press(1, { x: 0.4, y: 0.75 });
  touch.press(2, { x: 0.6, y: 0.75 });

  const isTaken = touch.press(3, { x: 0.1, y: 0.1 });
  touch.move(3, { x: 0.9, y: 0.9 }, FRAME);
  touch.lift(3);

  expect(isTaken).toBe(false);
  expect(placing()).toEqual(HALF);
});

test("a touch the system takes over leaves the picture where it was", () => {
  const { touch, placing } = touching();
  touch.press(1, { x: 0.5, y: 0.5 });
  touch.move(1, { x: 0.9, y: 0.5 }, FRAME);

  touch.cancel(1);

  expect(placing()).toEqual(HALF);
});

test("a picture still on its way takes no touch", () => {
  const touch = new CoverTouch(
    () => undefined,
    () => {
      throw new Error("placed a picture that isn't there");
    },
  );

  expect(touch.press(1, { x: 0.5, y: 0.5 })).toBe(false);
});

test.each([
  { goes: "lifted", letGo: "lift" },
  { goes: "taken over by the system", letGo: "cancel" },
] as const)(
  "a finger $goes while the picture is held still is let go, and moves nothing by it",
  ({ letGo }) => {
    let placing: Placing = HALF;
    let isHeld = false;
    const touch = new CoverTouch(
      () => (isHeld ? undefined : { size: SIZE, placing }),
      (to) => {
        placing = isHeld ? placing : to;
      },
    );
    touch.press(1, { x: 0.9, y: 0.5 });
    isHeld = true;
    touch[letGo](1);
    isHeld = false;
    const afterwards = placing;

    touch.press(2, { x: 0.5, y: 0.5 });
    touch.move(2, { x: 0.75, y: 0.375 }, FRAME);

    expect(afterwards).toEqual(HALF);
    expect(placing).toEqual({ left: 250, top: 875, width: 1000 });
  },
);
