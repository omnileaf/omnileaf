import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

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
} from "../../../tests/components/motion-states";

import type { CoverPath } from "./cover-url";
import CoverImage from "./CoverImage.svelte";

const FAST_EFFECTS_MS = 150;
const PICTURE_SIDE = 8;

let fades: Played[] = [];
let pictures = 0;

function noteFades(event: Event): void {
  if (event instanceof TransitionEvent && event.target instanceof Element) {
    fades.push(
      ...transitionsOn(event.target).filter(({ name }) => name === "opacity"),
    );
  }
}

/** Draws a picture no test has loaded before, so the browser cannot have it ready from its cache. */
function newPicture(): string {
  pictures += 1;
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE_SIDE;
  canvas.height = PICTURE_SIDE;
  const context = canvas.getContext("2d");
  if (context !== null) {
    context.fillStyle = `rgb(${String(pictures)}, 90, 120)`;
    context.fillRect(0, 0, PICTURE_SIDE, PICTURE_SIDE);
  }
  return canvas.toDataURL();
}

async function showCover(
  picture: string,
  screen: { width: number; height: number } = PHONE,
): Promise<HTMLImageElement> {
  await page.viewport(screen.width, screen.height);
  const shown = await render(CoverImage, {
    cover: { kind: "picture", path: "cover.jpg" as CoverPath },
    coverUrl: () => picture,
  });
  const image = shown.container.querySelector("img");
  if (image === null) {
    throw new Error("the cover drew no picture");
  }
  return image;
}

async function loaded(image: HTMLImageElement): Promise<void> {
  await expect
    .poll(() => image.complete && image.naturalWidth)
    .toBe(PICTURE_SIDE);
  await expect.poll(() => getComputedStyle(image).opacity).toBe("1");
}

beforeEach(() => {
  fades = [];
  followCorePlatform("android");
  document.addEventListener("transitionrun", noteFades);
});

afterEach(async () => {
  document.removeEventListener("transitionrun", noteFades);
  await forgetMotionStates();
  document.body.replaceChildren();
});

test("fades an Android phone's cover in over its placeholder on the fast effects time", async () => {
  const image = await showCover(newPicture());

  await loaded(image);

  expect(fades).toEqual([
    {
      name: "opacity",
      ms: FAST_EFFECTS_MS,
      easing: easingToken("effects"),
      from: "0",
      to: "1",
    },
  ]);
});

test("shows an Android phone's cover at once under reduced motion", async () => {
  await reduceMotionInTheMediaQuery();
  const image = await showCover(newPicture());

  await loaded(image);

  expect(fades).toEqual([]);
});

test("shows an Android phone's cover at once once the phone removes animations", async () => {
  removeAnimationsOnThePhone();
  const image = await showCover(newPicture());

  await loaded(image);

  expect(fades).toEqual([]);
});

test("shows an Android phone's cover at once with Loading and progress off", async () => {
  holdStill("loading");
  const image = await showCover(newPicture());

  await loaded(image);

  expect(fades).toEqual([]);
});

test("shows a cover the browser already holds at once", async () => {
  const picture = newPicture();
  await loaded(await showCover(picture));
  fades = [];

  const again = await showCover(picture);

  expect(getComputedStyle(again).opacity).toBe("1");
  await loaded(again);
  expect(fades).toEqual([]);
});

test("never hides an Android tablet's cover while it loads", async () => {
  const image = await showCover(newPicture(), TABLET);

  expect(getComputedStyle(image).opacity).toBe("1");
  await loaded(image);
  expect(fades).toEqual([]);
});
