import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import "../../app.css";

import {
  easingToken,
  forgetMotionStates,
  holdStill,
  PHONE,
  reduceMotionInTheMediaQuery,
  removeAnimationsOnThePhone,
  TABLET,
  transitionsOn,
} from "../../../tests/components/motion-states";

import { followCorePlatform } from "./platform";
import { TOP_BAR_FADE } from "./top-bar";

const FADE_MS = 150;

afterEach(async () => {
  await forgetMotionStates();
});

interface Faded {
  readonly name: string;
  readonly ms: number;
  readonly easing: string;
}

async function fadedBar(
  platform: "android" | "ios",
  screen: { width: number; height: number } = PHONE,
): Promise<Faded[]> {
  followCorePlatform(platform);
  await page.viewport(screen.width, screen.height);
  const bar = document.createElement("div");
  bar.className = `${TOP_BAR_FADE.colors} bg-transparent`;
  const title = document.createElement("span");
  title.className = `${TOP_BAR_FADE.opacity} opacity-0`;
  bar.append(title);
  document.body.append(bar);
  title.getBoundingClientRect();

  bar.className = `${TOP_BAR_FADE.colors} bg-background`;
  title.className = `${TOP_BAR_FADE.opacity} opacity-100`;

  const played = [...transitionsOn(bar), ...transitionsOn(title)].map(
    ({ name, ms, easing }) => ({ name, ms, easing }),
  );
  bar.remove();
  return played;
}

test("fills an Android phone's top bar and shows its title over fast effects on its spring", async () => {
  const effects = easingToken("effects");

  expect(await fadedBar("android")).toEqual([
    { name: "background-color", ms: FADE_MS, easing: effects },
    { name: "opacity", ms: FADE_MS, easing: effects },
  ]);
});

for (const [state, enter] of [
  ["under reduced motion", reduceMotionInTheMediaQuery],
  ["once the phone removes animations", removeAnimationsOnThePhone],
  [
    "with Navigation off",
    () => {
      holdStill("navigation");
    },
  ],
] as const) {
  test(`fills an Android phone's top bar and shows its title at once ${state}`, async () => {
    await enter();

    expect(await fadedBar("android")).toEqual([]);
  });
}

test("keeps the top bar's fade with Sheets and menus off", async () => {
  holdStill("sheets");

  expect(await fadedBar("android")).toHaveLength(2);
});

for (const [where, platform, screen] of [
  ["an Android tablet", "android", TABLET],
  ["an iPhone", "ios", PHONE],
] as const) {
  test(`keeps ${where}'s top bar fading over the fade on the plain ease`, async () => {
    expect(await fadedBar(platform, screen)).toEqual([
      { name: "background-color", ms: FADE_MS, easing: "ease" },
      { name: "opacity", ms: FADE_MS, easing: "ease" },
    ]);
  });
}
