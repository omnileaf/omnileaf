import { expect, test } from "vitest";

import "../../app.css";

import {
  isAcross,
  pagesAlong,
  settlesAt,
  swipesBetweenTabs,
  tabSwipedTo,
} from "./tab-swipe";

const WIDTH = 400;
const STRIDE = "100% + 1rem";

test("moves to the next tab on a swipe towards the start past a quarter of the width", () => {
  expect(
    tabSwipedTo({ moved: -120, width: WIDTH, velocity: 0, direction: "ltr" }),
  ).toBe(1);
});

test("moves to the tab before on a swipe towards the end", () => {
  expect(
    tabSwipedTo({ moved: 120, width: WIDTH, velocity: 0, direction: "ltr" }),
  ).toBe(-1);
});

test("turns the other way in a right-to-left layout", () => {
  expect(
    tabSwipedTo({ moved: -120, width: WIDTH, velocity: 0, direction: "rtl" }),
  ).toBe(-1);
});

test("stays on a short drag, unless it is a flick", () => {
  expect(
    tabSwipedTo({ moved: -40, width: WIDTH, velocity: 0, direction: "ltr" }),
  ).toBe(0);
  expect(
    tabSwipedTo({ moved: -40, width: WIDTH, velocity: -1, direction: "ltr" }),
  ).toBe(1);
});

test("takes a drag as a swipe across only once it runs mostly sideways", () => {
  expect(isAcross({ x: 12, y: 3 })).toBe(true);
  expect(isAcross({ x: 12, y: 10 })).toBe(false);
  expect(isAcross({ x: 4, y: 0 })).toBe(false);
});

test("settles a committed swipe one page stride on, in the direction it was dragged", () => {
  expect([
    settlesAt({ moved: -120, stride: STRIDE, step: 1 }),
    settlesAt({ moved: 120, stride: STRIDE, step: -1 }),
  ]).toEqual([pagesAlong(-1, STRIDE), pagesAlong(1, STRIDE)]);
});

test("settles a swipe that does not commit back where it began", () => {
  expect(settlesAt({ moved: -40, stride: STRIDE, step: 0 })).toBe(
    pagesAlong(0, STRIDE),
  );
});

test("lays pages a whole number of strides along, either way", () => {
  expect([pagesAlong(2, STRIDE), pagesAlong(-1, STRIDE)]).toEqual([
    `calc(2 * (${STRIDE}))`,
    `calc(-1 * (${STRIDE}))`,
  ]);
});

interface Settled {
  readonly duration: unknown;
  readonly easing: unknown;
}

function swipeAcross(
  settlesSmoothly: boolean,
  tokens: Readonly<Record<string, string>> = {},
): readonly Settled[] {
  const area = document.createElement("div");
  area.style.inlineSize = "400px";
  area.style.blockSize = "200px";
  const track = document.createElement("div");
  for (const [name, value] of Object.entries(tokens)) {
    track.style.setProperty(name, value);
  }
  area.append(track);
  document.body.append(area);
  const stop = swipesBetweenTabs({
    onSwipe: () => undefined,
    canStep: () => true,
    settlesSmoothly: () => settlesSmoothly,
    track: () => track,
    stride: STRIDE,
  })(area);
  const touch = (type: string, clientX: number) =>
    new PointerEvent(type, {
      pointerType: "touch",
      pointerId: 1,
      clientX,
      clientY: 100,
      bubbles: true,
    });
  area.dispatchEvent(touch("pointerdown", 300));
  area.dispatchEvent(touch("pointermove", 250));
  area.dispatchEvent(touch("pointermove", 200));
  area.dispatchEvent(touch("pointerup", 200));
  const settled = track.getAnimations().map((animation) => {
    const timing = animation.effect?.getTiming();
    return { duration: timing?.duration, easing: timing?.easing };
  });
  stop();
  area.remove();
  return settled;
}

test("settles a let-go swipe on the grow duration and the out curve", () => {
  expect(swipeAcross(true)).toEqual([{ duration: 200, easing: "ease-out" }]);
});

test("settles a let-go swipe on whatever the motion tokens hold", () => {
  expect(
    swipeAcross(true, {
      "--native-duration-grow": "1234ms",
      "--native-ease-out": "cubic-bezier(0.1, 0.2, 0.3, 0.4)",
    }),
  ).toEqual([{ duration: 1234, easing: "cubic-bezier(0.1, 0.2, 0.3, 0.4)" }]);
});

test("puts a let-go swipe in place at once when it should not settle smoothly", () => {
  expect(swipeAcross(false)).toEqual([]);
});
