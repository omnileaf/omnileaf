import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { commands } from "#lib/ipc/bindings.ts";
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
import { NEW_LIBRARY_LISTING } from "./library-listing";

const FAST_EFFECTS_MS = 150;
const PICTURE_SIDE = 8;
const THUMBNAIL = "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1";
const FIRST_COVER = `${THUMBNAIL}/1`;
const NEXT_COVER = `${THUMBNAIL}/2`;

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

async function listedCover(path: string): Promise<CoverPath> {
  mockIPC(() => ({ series: [{ cover: path }], next: null }));
  const listed = await commands.librarySeries(null, NEW_LIBRARY_LISTING);
  const cover = listed.status === "ok" ? listed.data.series[0]?.cover : null;
  if (cover === null || cover === undefined) {
    throw new Error("the library returned no cover");
  }
  return cover;
}

async function showCover(
  picture: string,
  screen: { width: number; height: number } = PHONE,
): Promise<HTMLImageElement> {
  await page.viewport(screen.width, screen.height);
  const shown = await render(CoverImage, {
    cover: { kind: "picture", path: await listedCover(FIRST_COVER) },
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
  clearMocks();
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

test("keeps a decoded cover when its replacement fails, then drops it when the tile changes owner", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const first = await listedCover(FIRST_COVER);
  const replacement = await listedCover(NEXT_COVER);
  const picture = newPicture();
  const owned = (path: CoverPath, owner: string) => ({
    kind: "picture" as const,
    path,
    owner,
  });
  const shown = await render(CoverImage, {
    cover: owned(first, "series:first"),
    coverUrl: (path: CoverPath) => (path === first ? picture : "data:,broken"),
  });
  const original = shown.container.querySelector("img");
  if (original === null) {
    throw new Error("the cover drew no picture");
  }
  await loaded(original);

  await shown.rerender({
    cover: owned(replacement, "series:first"),
  });
  await expect
    .poll(() => shown.container.querySelector("[data-failed]"))
    .not.toBeNull();
  expect(original.isConnected && getComputedStyle(original).opacity).toBe("1");
  expect(original.src).toBe(picture);

  await shown.rerender({
    cover: owned(replacement, "series:second"),
  });
  expect(original.isConnected).toBe(false);
});

test.each([
  ["allowed", (): void => undefined],
  ["reduced", reduceMotionInTheMediaQuery],
  ["system animations removed", removeAnimationsOnThePhone],
  [
    "Loading and progress off",
    () => {
      holdStill("loading");
    },
  ],
] as const)(
  "replaces a decoded cover with motion %s",
  async (motion, setMotion) => {
    await page.viewport(TABLET.width, TABLET.height);
    await setMotion();
    const first = await listedCover(FIRST_COVER);
    const second = await listedCover(NEXT_COVER);
    const initial = newPicture();
    const replacement = newPicture();
    const owner = "series:one";
    const shown = await render(CoverImage, {
      cover: { kind: "picture", path: first, owner },
      coverUrl: (path: CoverPath) => (path === first ? initial : replacement),
    });
    const image = shown.container.querySelector("img");
    if (image === null) {
      throw new Error("the cover drew no picture");
    }
    await loaded(image);

    await shown.rerender({ cover: { kind: "picture", path: second, owner } });

    await expect.poll(() => image.isConnected).toBe(false);
    const replaced = shown.container.querySelector("img");
    expect(replaced?.src).toBe(replacement);
    expect(fades).toEqual(
      motion === "allowed"
        ? [
            {
              name: "opacity",
              ms: FAST_EFFECTS_MS,
              easing: easingToken("effects"),
              from: "0",
              to: "1",
            },
          ]
        : [],
    );
  },
);
