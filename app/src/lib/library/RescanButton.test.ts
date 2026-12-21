import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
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

import { commands, type Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { readFolderList } from "./library-folders.svelte";
import { Rescans } from "./rescans.svelte";
import RescanButton from "./RescanButton.svelte";

const FOLDER = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location: "/books/Comics",
  isAvailable: true,
};

afterEach(async () => {
  clearMocks();
  await forgetMotionStates();
});

async function turnsWhileRescanning(
  screen: { width: number; height: number } = PHONE,
  platform: Platform = "android",
): Promise<number[]> {
  followCorePlatform(platform);
  await page.viewport(screen.width, screen.height);
  mockIPC(() => ({ folders: [FOLDER], next: null }));
  const folders = await readFolderList(commands.libraryFolders);
  if (folders.kind !== "loaded" || folders.linked[0] === undefined) {
    throw new Error("the linked folder is missing");
  }
  const [folder] = folders.linked;
  const rescans = new Rescans(
    () => new Promise(() => undefined),
    () => {
      throw new Error("the icon test does not remove books");
    },
    () => folders,
  );
  void rescans.rescan(folder);
  const shown = await render(RescanButton, {
    folder,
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
