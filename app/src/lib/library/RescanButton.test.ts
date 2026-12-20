import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import {
  animationsOn,
  forgetMotionStates,
  holdStill,
  PHONE,
  reduceMotionInTheMediaQuery,
  removeAnimationsOnThePhone,
  TABLET,
} from "../../../tests/components/motion-states";

import type { LibraryFolder } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import type { Rescans } from "./rescans.svelte";
import RescanButton from "./RescanButton.svelte";

const FOLDER = {
  id: "comics",
  kind: "local",
  name: "Comics",
  location: "/books/Comics",
  isAvailable: true,
} as unknown as LibraryFolder;

const RESCANNING = {
  isBusy: true,
  isRescanning: () => true,
  rescan: () => Promise.resolve(),
} as unknown as Rescans;

afterEach(async () => {
  await forgetMotionStates();
});

async function turnsWhileRescanning(
  screen: { width: number; height: number } = PHONE,
): Promise<number[]> {
  followCorePlatform("android");
  await page.viewport(screen.width, screen.height);
  const shown = await render(RescanButton, {
    folder: FOLDER,
    rescans: RESCANNING,
    usesStandIns: false,
  });
  const icon = shown.container.querySelector("[data-icon], svg");
  if (icon === null) {
    throw new Error("the button has no icon");
  }
  return animationsOn(icon).map(({ ms }) => ms);
}

test("turns an Android phone's rescan icon once a second while it rescans", async () => {
  expect(await turnsWhileRescanning()).toEqual([1000]);
});

test("turns an Android phone's rescan icon at half speed with Loading and progress off", async () => {
  holdStill("loading");

  expect(await turnsWhileRescanning()).toEqual([2000]);
});

test("keeps an Android phone's rescan icon turning at half speed under reduced motion", async () => {
  await reduceMotionInTheMediaQuery();

  expect(await turnsWhileRescanning()).toEqual([2000]);
});

test("stands an Android phone's rescan icon still once the phone removes animations", async () => {
  removeAnimationsOnThePhone();

  expect(await turnsWhileRescanning()).toEqual([]);
});

test("stands an Android tablet's rescan icon still under reduced motion", async () => {
  await reduceMotionInTheMediaQuery();

  expect(await turnsWhileRescanning(TABLET)).toEqual([]);
});
