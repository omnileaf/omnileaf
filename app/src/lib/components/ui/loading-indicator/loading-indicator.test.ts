import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import {
  forgetMotionStates,
  holdStill,
  reduceMotionInTheMediaQuery,
  TABLET,
} from "../../../../../tests/components/motion-states";

import LoadingIndicator from "./loading-indicator.svelte";
import { LOADING_INDICATOR_SHAPES } from "./shapes.ts";

const SIZE = 48;
const CYCLE_MS = 5000;
const SLOW_CYCLE_MS = 10_000;
const STEPS = LOADING_INDICATOR_SHAPES.length;
const SAMPLES_PER_STEP = 16;
const ANDROID_ACCENT = {
  light: "rgb(50, 106, 77)",
  dark: "rgb(120, 217, 159)",
} as const;

afterEach(async () => {
  await forgetMotionStates();
  const root = document.documentElement;
  delete root.dataset.platform;
  delete root.dataset.theme;
  delete root.dataset.systemMotion;
  delete root.dataset.still;
  document.body.replaceChildren();
});

function drawingOf(container: HTMLElement): HTMLElement {
  const drawing = container.querySelector<HTMLElement>(
    "[data-slot=loading-indicator]",
  );
  if (drawing === null) {
    throw new Error("the loading indicator drew nothing");
  }
  return drawing;
}

function shapesOf(drawing: HTMLElement): SVGSVGElement[] {
  return [...drawing.querySelectorAll("svg")];
}

function shownShapes(drawing: HTMLElement): number[] {
  return shapesOf(drawing)
    .map((shape, step) => ({ step, opacity: getComputedStyle(shape).opacity }))
    .filter(({ opacity }) => Number(opacity) > 0)
    .map(({ step }) => step);
}

function cssAnimationsOf(element: Element): CSSAnimation[] {
  return element
    .getAnimations({ subtree: true })
    .filter((animation) => animation instanceof CSSAnimation);
}

function cycleOf(animation: Animation): number {
  return Number(animation.effect?.getComputedTiming().duration);
}

function seekAll(drawing: HTMLElement, time: number): void {
  for (const animation of cssAnimationsOf(drawing)) {
    animation.pause();
    animation.currentTime = time;
  }
}

test("draws its shapes 48 px square", async () => {
  followCorePlatform("android");
  const screen = await render(LoadingIndicator, { size: SIZE });

  const drawing = drawingOf(screen.container);

  expect(drawing.getBoundingClientRect()).toMatchObject({
    width: SIZE,
    height: SIZE,
  });
  expect(shapesOf(drawing)).toHaveLength(STEPS);
  for (const shape of shapesOf(drawing)) {
    expect(shape.getBoundingClientRect()).toMatchObject({
      width: SIZE,
      height: SIZE,
    });
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`draws in the Android accent in the ${theme} theme`, async () => {
    followCorePlatform("android");
    document.documentElement.dataset.theme = theme;
    const screen = await render(LoadingIndicator, { size: SIZE });

    const drawing = drawingOf(screen.container);

    expect(getComputedStyle(drawing).color).toBe(ANDROID_ACCENT[theme]);
    for (const path of drawing.querySelectorAll("path")) {
      expect(getComputedStyle(path).fill).toBe(ANDROID_ACCENT[theme]);
    }
  });
}

test("names what it waits on in text only a screen reader reads", async () => {
  const screen = await render(LoadingIndicator, {
    size: SIZE,
    label: "Loading page 3",
  });

  const label = screen.getByText("Loading page 3");

  await expect.element(label).toHaveClass("sr-only");
  expect(drawingOf(screen.container)).toHaveAttribute("aria-hidden", "true");
});

const MOTION_CASES = [
  { system: "kept", loading: "on", cycle: CYCLE_MS },
  { system: "kept", loading: "off", cycle: SLOW_CYCLE_MS },
  { system: "removed", loading: "on", cycle: undefined },
  { system: "removed", loading: "off", cycle: undefined },
] as const;

for (const { system, loading, cycle } of MOTION_CASES) {
  test(`with the system's animations ${system} and Loading ${loading}, ${cycle === undefined ? "rests on one shape" : `turns once every ${String(cycle)} ms`}`, async () => {
    followCorePlatform("android");
    document.documentElement.dataset.systemMotion = system;
    if (loading === "off") {
      document.documentElement.dataset.still = "loading";
    }
    const screen = await render(LoadingIndicator, { size: SIZE });

    const drawing = drawingOf(screen.container);
    const animations = cssAnimationsOf(drawing);

    if (cycle === undefined) {
      expect(animations).toEqual([]);
      expect(getComputedStyle(drawing).rotate).toBe("none");
      expect(shownShapes(drawing)).toEqual([0]);
    } else {
      expect(
        animations.map(({ animationName }) => animationName).sort(),
      ).toEqual([
        ...Array<string>(STEPS).fill("indicator-shape"),
        "indicator-turn",
      ]);
      expect(animations.map(cycleOf)).toEqual(
        Array<number>(STEPS + 1).fill(cycle),
      );
    }
  });
}

test("keeps every shape round the middle it turns on", async () => {
  const screen = await render(LoadingIndicator, { size: SIZE });

  const middle = new DOMPoint(SIZE / 2, SIZE / 2);

  for (const path of drawingOf(screen.container).querySelectorAll("path")) {
    expect(path.isPointInFill(middle)).toBe(true);
  }
});

test("never lets its middle fade while one shape gives way to the next", async () => {
  followCorePlatform("android");
  document.documentElement.dataset.systemMotion = "kept";
  const screen = await render(LoadingIndicator, { size: SIZE });
  const drawing = drawingOf(screen.container);
  const samples = STEPS * SAMPLES_PER_STEP;

  const thinnest = Math.min(
    ...Array.from({ length: samples + 1 }, (_, sample) => {
      seekAll(drawing, (CYCLE_MS * sample) / samples);
      const clear = shapesOf(drawing).reduce(
        (through, shape) =>
          through * (1 - Number(getComputedStyle(shape).opacity)),
        1,
      );
      return 1 - clear;
    }),
  );

  expect(thinnest).toBe(1);
});

test("shows the next shape a seventh of the way round, turned three turns over seven", async () => {
  followCorePlatform("android");
  document.documentElement.dataset.systemMotion = "kept";
  const screen = await render(LoadingIndicator, { size: SIZE });
  const drawing = drawingOf(screen.container);

  seekAll(drawing, CYCLE_MS / STEPS);

  expect(shownShapes(drawing)).toEqual([1]);
  expect(Number.parseFloat(getComputedStyle(drawing).rotate)).toBeCloseTo(
    1080 / STEPS,
    1,
  );
});

test("runs no animation while it is hidden", async () => {
  followCorePlatform("android");
  document.documentElement.dataset.systemMotion = "kept";
  const hidden = document.createElement("div");
  hidden.hidden = true;
  document.body.append(hidden);

  const screen = await render(LoadingIndicator, {
    target: hidden,
    props: { size: SIZE },
  });

  expect(cssAnimationsOf(drawingOf(screen.container))).toEqual([]);
});

for (const loading of ["on", "off"] as const) {
  test(`keeps turning at half speed on an Android phone under reduced motion with Loading ${loading}`, async () => {
    await reduceMotionInTheMediaQuery();
    followCorePlatform("android");
    if (loading === "off") {
      holdStill("loading");
    }
    const screen = await render(LoadingIndicator, { size: SIZE });

    const animations = cssAnimationsOf(drawingOf(screen.container));

    expect(animations.map(cycleOf)).toEqual(
      Array<number>(STEPS + 1).fill(SLOW_CYCLE_MS),
    );
  });
}

test("rests on one shape on an Android tablet under reduced motion", async () => {
  await reduceMotionInTheMediaQuery();
  await page.viewport(TABLET.width, TABLET.height);
  followCorePlatform("android");
  const screen = await render(LoadingIndicator, { size: SIZE });

  expect(cssAnimationsOf(drawingOf(screen.container))).toEqual([]);
});
