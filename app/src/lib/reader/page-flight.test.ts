import { expect, test } from "vitest";

import { overshootOf, slideTiming, turnsOnScreen } from "./page-flight";

const WIDTH = 400;
const LEFT_TO_RIGHT = 1;
const RIGHT_TO_LEFT = -1;

test("shows only the page itself at rest", () => {
  const onScreen = turnsOnScreen({ from: 0, to: 0 }, WIDTH, LEFT_TO_RIGHT);

  expect(onScreen).toEqual({ low: 0, high: 0 });
});

test("brings in the page on the side a drag uncovers", () => {
  const forward = turnsOnScreen({ from: -100, to: -100 }, WIDTH, LEFT_TO_RIGHT);
  const back = turnsOnScreen({ from: 100, to: 100 }, WIDTH, LEFT_TO_RIGHT);
  const forwardRightToLeft = turnsOnScreen(
    { from: 100, to: 100 },
    WIDTH,
    RIGHT_TO_LEFT,
  );

  expect([forward, back, forwardRightToLeft]).toEqual([
    { low: 0, high: 1 },
    { low: -1, high: 0 },
    { low: 0, high: 1 },
  ]);
});

test("keeps every page a slide passes over, from where it starts to where it ends", () => {
  const oneTurn = turnsOnScreen({ from: WIDTH, to: 0 }, WIDTH, LEFT_TO_RIGHT);
  const runOfTurns = turnsOnScreen(
    { from: 2.5 * WIDTH, to: 0 },
    WIDTH,
    LEFT_TO_RIGHT,
  );

  expect([oneTurn, runOfTurns]).toEqual([
    { low: -1, high: 0 },
    { low: -3, high: 0 },
  ]);
});

test("shows only the page itself before the space is measured", () => {
  const onScreen = turnsOnScreen({ from: 100, to: 0 }, 0, LEFT_TO_RIGHT);

  expect(onScreen).toEqual({ low: 0, high: 0 });
});

function timedElement(): HTMLElement {
  const element = document.createElement("div");
  element.style.setProperty("--transition-duration-slide", "350ms");
  element.style.setProperty("--ease-emphasized", "cubic-bezier(0.2, 0, 0, 1)");
  element.style.setProperty("--ease-out", "cubic-bezier(0, 0, 0.58, 1)");
  element.style.setProperty("--transition-duration-fast-spatial", "383ms");
  element.style.setProperty("--ease-fast-spatial", "linear(0, 1.09 38%, 1)");
  document.body.append(element);
  return element;
}

test("settles on the emphasized curve from rest and eases out of a drag", () => {
  const element = timedElement();

  const timings = [
    slideTiming(element, { start: "fromRest", settle: "curve" }),
    slideTiming(element, { start: "inMotion", settle: "curve" }),
  ];
  element.remove();

  expect(timings).toEqual([
    { duration: 350, easing: "cubic-bezier(0.2, 0, 0, 1)", overshoot: 0 },
    { duration: 350, easing: "cubic-bezier(0, 0, 0.58, 1)", overshoot: 0 },
  ]);
});

test("settles on the fast spatial spring however the slide starts", () => {
  const element = timedElement();

  const timings = [
    slideTiming(element, { start: "fromRest", settle: "spring" }),
    slideTiming(element, { start: "inMotion", settle: "spring" }),
  ];
  element.remove();

  expect(
    timings.map(({ duration, easing, overshoot }) => ({
      duration,
      easing,
      overshoot: overshoot.toFixed(3),
    })),
  ).toEqual([
    { duration: 383, easing: "linear(0, 1.09 38%, 1)", overshoot: "0.090" },
    { duration: 383, easing: "linear(0, 1.09 38%, 1)", overshoot: "0.090" },
  ]);
});

test.each([
  ["instant", 0],
  ["fast", 220],
  ["normal", 350],
  ["slow", 500],
] as const)(
  "uses the %s time on both curves and springs",
  (speed, duration) => {
    const element = timedElement();

    const curve = slideTiming(
      element,
      { start: "fromRest", settle: "curve" },
      speed,
    );
    const spring = slideTiming(
      element,
      { start: "inMotion", settle: "spring" },
      speed,
    );
    element.remove();

    expect([curve.duration, spring.duration]).toEqual([duration, duration]);
  },
);

test("does not restore motion suppressed by the duration tokens", () => {
  const element = timedElement();
  element.style.setProperty("--transition-duration-fast-spatial", "0ms");

  const timing = slideTiming(
    element,
    { start: "fromRest", settle: "spring" },
    "slow",
  );
  element.remove();

  expect(timing.duration).toBe(0);
});

test("measures how far a spring carries past its end", () => {
  expect(
    [
      overshootOf("linear(0, 0.25 7.8%, 1.092 38.3%, 0.99 66.2%, 1)"),
      overshootOf("linear(0, 0.5, 1)"),
      overshootOf("cubic-bezier(0.2, 0, 0, 1)"),
    ].map((overshoot) => overshoot.toFixed(3)),
  ).toEqual(["0.092", "0.000", "0.000"]);
});

test("paints the page past the one a spring settles on while it bounces beyond it", () => {
  const onScreen = turnsOnScreen(
    { from: WIDTH, to: -0.092 * WIDTH },
    WIDTH,
    LEFT_TO_RIGHT,
  );

  expect(onScreen).toEqual({ low: -1, high: 1 });
});
