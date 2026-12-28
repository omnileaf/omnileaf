import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  easingToken,
  forgetMotionStates,
  holdStill,
  OTHER_THAN_ANDROID_PHONES,
  PHONE,
  reduceMotionInTheMediaQuery,
  removeAnimationsOnThePhone,
  TABLET,
  transitionsOn,
} from "../../../../../tests/components/motion-states";

import Switch from "./switch.svelte";

const FAST_SPATIAL_MS = 383;
const START = "left";
const OFF_CENTRE_PX = 16;
const ON_CENTRE_PX = 36;

afterEach(async () => {
  await forgetMotionStates();
});

async function flipAnAndroidSwitch(
  screen: { width: number; height: number } = PHONE,
): Promise<HTMLElement> {
  followCorePlatform("android");
  await page.viewport(screen.width, screen.height);
  const shown = await render(Switch, {
    checked: false,
    "aria-label": "Sheets and menus",
  });
  const knob = knobOf();
  knob.getBoundingClientRect();
  await shown.rerender({ checked: true });
  return knob;
}

function knobOf(): HTMLElement {
  const knob = page
    .getByRole("switch", { name: "Sheets and menus" })
    .element()
    .querySelector("[data-switch-thumb]");
  if (!(knob instanceof HTMLElement)) {
    throw new Error("the switch has no knob");
  }
  return knob;
}

function centreFromTrackStart(knob: HTMLElement): number {
  const track = knob.parentElement?.getBoundingClientRect();
  const box = knob.getBoundingClientRect();
  return box.left + box.width / 2 - (track?.left ?? 0);
}

test("slides and grows an Android phone switch's knob on the fast spatial spring", async () => {
  const knob = await flipAnAndroidSwitch();

  const played = transitionsOn(knob);

  expect(played.map(({ name }) => name)).toEqual(
    expect.arrayContaining([START, "width"]),
  );
  for (const { ms, easing } of played) {
    expect(ms).toBe(FAST_SPATIAL_MS);
    expect(easing).toBe(easingToken("fast-spatial"));
  }
  expect(played.find(({ name }) => name === START)).toMatchObject({
    from: "6px",
    to: "calc(100% - 26px)",
  });
});

test("rests an Android phone switch's knob where the track's ends put it", async () => {
  followCorePlatform("android");
  await page.viewport(PHONE.width, PHONE.height);
  const shown = await render(Switch, {
    checked: false,
    "aria-label": "Sheets and menus",
  });
  const off = centreFromTrackStart(knobOf());

  await shown.rerender({ checked: true });
  for (const animation of knobOf().getAnimations()) {
    animation.finish();
  }

  expect([off, centreFromTrackStart(knobOf())]).toEqual([
    OFF_CENTRE_PX,
    ON_CENTRE_PX,
  ]);
});

test("flips an Android phone switch at once under reduced motion", async () => {
  await reduceMotionInTheMediaQuery();

  const knob = await flipAnAndroidSwitch();

  expect(transitionsOn(knob)).toEqual([]);
});

test("flips an Android phone switch at once once the phone removes animations", async () => {
  removeAnimationsOnThePhone();

  const knob = await flipAnAndroidSwitch();

  expect(transitionsOn(knob)).toEqual([]);
});

test("flips an Android phone switch at once with Sheets and menus off", async () => {
  holdStill("sheets");

  const knob = await flipAnAndroidSwitch();

  expect(transitionsOn(knob)).toEqual([]);
});

test("still slides an Android phone switch's knob with Navigation off", async () => {
  holdStill("navigation");

  const knob = await flipAnAndroidSwitch();

  expect(transitionsOn(knob).map(({ name }) => name)).toContain(START);
});

test("keeps an Android tablet switch's knob jumping across while it grows on the emphasized curve", async () => {
  const knob = await flipAnAndroidSwitch(TABLET);

  const played = transitionsOn(knob);

  expect(played.map(({ name }) => name)).not.toContain(START);
  expect(played.find(({ name }) => name === "width")).toMatchObject({
    ms: FAST_SPATIAL_MS,
    easing: easingToken("emphasized"),
  });
});

const FAST_EFFECTS_MS = 150;

async function flippedTrack(
  platform: Platform = "android",
  screen: { width: number; height: number } = PHONE,
): Promise<HTMLElement> {
  followCorePlatform(platform);
  await page.viewport(screen.width, screen.height);
  const shown = await render(Switch, {
    checked: false,
    "aria-label": "Sheets and menus",
  });
  const track = knobOf().parentElement;
  if (track === null) {
    throw new Error("the switch has no track");
  }
  track.getBoundingClientRect();
  await shown.rerender({ checked: true });
  return track;
}

test("fills an Android phone switch's track over fast effects on its spring", async () => {
  const played = transitionsOn(await flippedTrack());

  expect(played.map(({ name }) => name)).toContain("background-color");
  for (const { ms, easing } of played) {
    expect({ ms, easing }).toEqual({
      ms: FAST_EFFECTS_MS,
      easing: easingToken("effects"),
    });
  }
});

for (const [state, enter] of [
  ["under reduced motion", reduceMotionInTheMediaQuery],
  ["once the phone removes animations", removeAnimationsOnThePhone],
  [
    "with Sheets and menus off",
    () => {
      holdStill("sheets");
    },
  ],
] as const) {
  test(`fills an Android phone switch's track at once ${state}`, async () => {
    await enter();

    expect(transitionsOn(await flippedTrack())).toEqual([]);
  });
}

function timingsOf(track: HTMLElement): { ms: number; easing: string }[] {
  const seen = new Map<string, { ms: number; easing: string }>();
  for (const { ms, easing } of transitionsOn(track)) {
    seen.set(`${String(ms)} ${easing}`, { ms, easing });
  }
  return [...seen.values()];
}

for (const { where, platform, screen } of OTHER_THAN_ANDROID_PHONES) {
  for (const [state, enter] of [
    ["", () => undefined],
    [
      " with Sheets and menus off",
      () => {
        holdStill("sheets");
      },
    ],
    [
      " with Navigation off",
      () => {
        holdStill("navigation");
      },
    ],
  ] as const) {
    test(`keeps ${where}'s switch track filling over the fade on the plain ease${state}`, async () => {
      enter();

      expect(timingsOf(await flippedTrack(platform, screen))).toEqual([
        { ms: FAST_EFFECTS_MS, easing: "ease" },
      ]);
    });
  }

  test(`fills ${where}'s switch track at once under reduced motion`, async () => {
    await reduceMotionInTheMediaQuery();

    expect(transitionsOn(await flippedTrack(platform, screen))).toEqual([]);
  });
}
