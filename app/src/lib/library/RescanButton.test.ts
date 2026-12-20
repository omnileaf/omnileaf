import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import {
  animationsOn,
  forgetMotionStates,
  holdStill,
  OTHER_THAN_ANDROID_PHONES,
  PHONE,
  reduceMotionInTheMediaQuery,
  removeAnimationsOnThePhone,
} from "../../../tests/components/motion-states";

import type { LibraryFolder, Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { Rescans } from "./rescans.svelte";
import RescanButton from "./RescanButton.svelte";

const FOLDER: LibraryFolder = {
  id: "2" as LibraryFolder["id"],
  kind: "linked",
  name: "Comics",
  location: "/books/Comics",
  isAvailable: true,
};

afterEach(async () => {
  await forgetMotionStates();
});

async function turnsWhileRescanning(
  screen: { width: number; height: number } = PHONE,
  platform: Platform = "android",
): Promise<number[]> {
  followCorePlatform(platform);
  await page.viewport(screen.width, screen.height);
  const rescans = new Rescans(
    () => new Promise(() => undefined),
    () => {
      throw new Error("the icon test does not remove books");
    },
    () => ({ kind: "loaded", home: undefined, linked: [FOLDER] }),
  );
  void rescans.rescan(FOLDER);
  const shown = await render(RescanButton, {
    folder: FOLDER,
    rescans,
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

for (const { where, platform, screen } of OTHER_THAN_ANDROID_PHONES) {
  test(`turns ${where}'s rescan icon once a second while it rescans`, async () => {
    expect(await turnsWhileRescanning(screen, platform)).toEqual([1000]);
  });

  test(`turns ${where}'s rescan icon at half speed with Loading and progress off`, async () => {
    holdStill("loading");

    expect(await turnsWhileRescanning(screen, platform)).toEqual([2000]);
  });

  test(`stands ${where}'s rescan icon still under reduced motion`, async () => {
    await reduceMotionInTheMediaQuery();

    expect(await turnsWhileRescanning(screen, platform)).toEqual([]);
  });
}
