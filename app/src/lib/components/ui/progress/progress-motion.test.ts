import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import {
  easingToken,
  forgetMotionStates,
  holdStill,
  PHONE,
  type Played,
  reduceMotionInTheMediaQuery,
  removeAnimationsOnThePhone,
  TABLET,
  transitionsOn,
} from "../../../../../tests/components/motion-states";

import Progress from "./progress.svelte";

const FAST_EFFECTS_MS = 150;
const SLIDE_MS = 350;

afterEach(async () => {
  await forgetMotionStates();
});

async function fillAnAndroidBar(
  screen: { width: number; height: number } = PHONE,
): Promise<Played[]> {
  followCorePlatform("android");
  await page.viewport(screen.width, screen.height);
  const shown = await render(Progress, { value: 20, "aria-label": "Scanning" });
  const bar = shown
    .getByRole("progressbar", { name: "Scanning" })
    .element() as HTMLElement;
  const fill = bar.firstElementChild;
  if (!(fill instanceof HTMLElement)) {
    throw new Error("the bar drew no fill");
  }
  fill.getBoundingClientRect();
  await shown.rerender({ value: 60 });
  return transitionsOn(fill);
}

test("eases an Android phone's fill to each value over the fast effects time", async () => {
  const played = await fillAnAndroidBar();

  expect(played.find(({ name }) => name === "flex-basis")).toEqual({
    name: "flex-basis",
    ms: FAST_EFFECTS_MS,
    easing: easingToken("effects"),
    from: "20%",
    to: "60%",
  });
});

test("jumps an Android phone's fill under reduced motion", async () => {
  await reduceMotionInTheMediaQuery();

  expect(await fillAnAndroidBar()).toEqual([]);
});

test("jumps an Android phone's fill once the phone removes animations", async () => {
  removeAnimationsOnThePhone();

  expect(await fillAnAndroidBar()).toEqual([]);
});

test("jumps an Android phone's fill with Loading and progress off", async () => {
  holdStill("loading");

  expect(await fillAnAndroidBar()).toEqual([]);
});

test("keeps an Android tablet's fill on the slide time and the emphasized curve", async () => {
  const played = await fillAnAndroidBar(TABLET);

  expect(played.find(({ name }) => name === "flex-basis")).toMatchObject({
    ms: SLIDE_MS,
    easing: easingToken("emphasized"),
  });
});
