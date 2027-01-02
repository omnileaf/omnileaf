import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { commands } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  easingToken,
  forgetMotionStates,
  holdStill,
  OTHER_THAN_ANDROID_PHONES,
  PHONE,
  type Played,
  reduceMotionInTheMediaQuery,
  removeAnimationsOnThePhone,
  TABLET,
  transitionIn,
} from "../../../tests/components/motion-states";

import type { CoverPath } from "./cover-url";
import CoverImage from "./CoverImage.svelte";
import { NEW_LIBRARY_LISTING } from "./library-listing";
import type { ShownCover } from "./series-look";
import { REMEMBERED_COVERS_LIMIT, shownCovers } from "./shown-covers";

const FAST_EFFECTS_MS = 150;
const FADE_START_LIMIT_MS = 5_000;
const PICTURE_SIDE = 8;
const THUMBNAIL = "thumb/v1/0190a3e4-0000-8000-8000-000000000001/1";
const FIRST_COVER = `${THUMBNAIL}/1`;
const NEXT_COVER = `${THUMBNAIL}/2`;
const LAST_COVER = `${THUMBNAIL}/3`;
const OWNER = "series:one";

let fades: Played[] = [];
let cutShort = 0;
let pictures = 0;

function noteFades(event: Event): void {
  if (event instanceof TransitionEvent && event.propertyName === "opacity") {
    fades.push(transitionIn(event));
  }
}

/** The fades begun so far, read a frame on because the browser tells of a transition only with its next frame. */
async function fadesSoFar(): Promise<Played[]> {
  await new Promise(requestAnimationFrame);
  return fades;
}

async function forgetFades(): Promise<void> {
  await fadesSoFar();
  fades = [];
}

function noteCutShort(event: Event): void {
  if (event instanceof TransitionEvent && event.propertyName === "opacity") {
    cutShort += 1;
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
  await expect.poll(() => shownCovers.isHeld(image.src)).toBe(true);
  await expect.poll(() => getComputedStyle(image).opacity).toBe("1");
}

interface Layer {
  readonly src: string;
  readonly opacity: string;
  readonly isVeiled: boolean;
  readonly isDrawn: boolean;
}

function layersIn(container: Element): Layer[] {
  return [...container.querySelectorAll("img")].map((image) => {
    const { opacity, filter } = getComputedStyle(image);
    return {
      src: image.src,
      opacity,
      isVeiled: filter !== "none",
      isDrawn: image.complete && image.naturalWidth > 0,
    };
  });
}

function showsWholeCover(layers: readonly Layer[]): boolean {
  return layers.some(({ opacity, isDrawn }) => opacity === "1" && isDrawn);
}

function recordFrames(container: Element): Layer[][] {
  const frames: Layer[][] = [];
  const record = (): void => {
    if (container.isConnected) {
      frames.push(layersIn(container));
      requestAnimationFrame(record);
    }
  };
  requestAnimationFrame(record);
  return frames;
}

async function framesPass(
  frames: readonly unknown[],
  count = 3,
): Promise<void> {
  const enough = frames.length + count;
  await expect.poll(() => frames.length).toBeGreaterThanOrEqual(enough);
}

function fadeOf(picture: string, container: Element): Animation | undefined {
  return [...container.querySelectorAll("img")]
    .find(({ src }) => src === picture)
    ?.getAnimations()
    .find((animation) => animation instanceof CSSTransition);
}

/** Stops the coming fade to a picture part of the way before a frame of it is drawn, so a test can act while both covers are drawn. */
async function holdFade(
  picture: string,
  container: Element,
): Promise<Animation> {
  const { promise, resolve, reject } = Promise.withResolvers<Animation>();
  const watcher = new MutationObserver(() => {
    const fade = fadeOf(picture, container);
    if (fade !== undefined) {
      watcher.disconnect();
      clearTimeout(givenUp);
      fade.pause();
      fade.currentTime = FAST_EFFECTS_MS / 2;
      resolve(fade);
    }
  });
  const givenUp = setTimeout(() => {
    watcher.disconnect();
    reject(new Error(`no fade to ${picture} started`));
  }, FADE_START_LIMIT_MS);
  watcher.observe(container, {
    attributes: true,
    childList: true,
    subtree: true,
  });
  return promise;
}

async function showReplaceable(): Promise<{
  container: HTMLElement;
  original: HTMLImageElement;
  pictures: Record<"first" | "next" | "last", string>;
  covers: Record<"first" | "next" | "last", ShownCover>;
  show: (cover: ShownCover, isBlurred?: boolean) => Promise<void>;
}> {
  await page.viewport(TABLET.width, TABLET.height);
  const paths = {
    first: await listedCover(FIRST_COVER),
    next: await listedCover(NEXT_COVER),
    last: await listedCover(LAST_COVER),
  };
  const pictures = {
    first: newPicture(),
    next: newPicture(),
    last: newPicture(),
  };
  const owned = (path: CoverPath): ShownCover => ({
    kind: "picture",
    path,
    owner: OWNER,
  });
  const covers = {
    first: owned(paths.first),
    next: owned(paths.next),
    last: owned(paths.last),
  };
  const shown = await render(CoverImage, {
    cover: covers.first,
    coverUrl: (path: CoverPath) =>
      path === paths.first
        ? pictures.first
        : path === paths.next
          ? pictures.next
          : pictures.last,
  });
  const original = shown.container.querySelector("img");
  if (original === null) {
    throw new Error("the cover drew no picture");
  }
  await loaded(original);
  return {
    container: shown.container,
    original,
    pictures,
    covers,
    show: async (cover, isBlurred = false) => {
      await shown.rerender({ cover, isBlurred });
    },
  };
}

beforeEach(() => {
  fades = [];
  cutShort = 0;
  followCorePlatform("android");
  document.addEventListener("transitionrun", noteFades);
  document.addEventListener("transitioncancel", noteCutShort);
});

afterEach(async () => {
  vi.restoreAllMocks();
  document.removeEventListener("transitionrun", noteFades);
  document.removeEventListener("transitioncancel", noteCutShort);
  clearMocks();
  await forgetMotionStates();
  document.body.replaceChildren();
});

test("offers a cover to be lifted into the reader only while it isn't blurred", async () => {
  const { container, covers, show } = await showReplaceable();
  expect(container.querySelectorAll("img[data-cover-art]")).toHaveLength(1);

  await show(covers.first, true);

  expect(container.querySelectorAll("img[data-cover-art]")).toHaveLength(0);
});

test("fades an Android phone's cover in over its placeholder on the fast effects time", async () => {
  const image = await showCover(newPicture());

  await loaded(image);

  expect(await fadesSoFar()).toEqual([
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

  expect(await fadesSoFar()).toEqual([]);
});

test("shows an Android phone's cover at once once the phone removes animations", async () => {
  removeAnimationsOnThePhone();
  const image = await showCover(newPicture());

  await loaded(image);

  expect(await fadesSoFar()).toEqual([]);
});

test("shows an Android phone's cover at once with Loading and progress off", async () => {
  holdStill("loading");
  const image = await showCover(newPicture());

  await loaded(image);

  expect(await fadesSoFar()).toEqual([]);
});

test("shows a cover the browser already holds at once", async () => {
  const picture = newPicture();
  await loaded(await showCover(picture));
  await forgetFades();

  const again = await showCover(picture);

  expect(getComputedStyle(again).opacity).toBe("1");
  await loaded(again);
  expect(await fadesSoFar()).toEqual([]);
});

test("fades in a cover shown before that the browser has since let go of", async () => {
  const picture = newPicture();
  await loaded(await showCover(picture));
  await forgetFades();
  const complete = vi
    .spyOn(HTMLImageElement.prototype, "complete", "get")
    .mockReturnValue(false);

  const again = await showCover(picture);

  expect(getComputedStyle(again).opacity).toBe("0");
  complete.mockRestore();
  again.dispatchEvent(new Event("load"));
  await loaded(again);
  expect(await fadesSoFar()).toHaveLength(1);
});

test("never hides an Android tablet's cover while it loads", async () => {
  const image = await showCover(newPicture(), TABLET);

  expect(getComputedStyle(image).opacity).toBe("1");
  await loaded(image);
  expect(await fadesSoFar()).toEqual([]);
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
    expect(await fadesSoFar()).toEqual(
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

test.each(OTHER_THAN_ANDROID_PHONES)(
  "crossfades a replacement once on $where",
  async ({ platform, screen }) => {
    const { container, pictures, covers, show } = await showReplaceable();
    followCorePlatform(platform);
    await page.viewport(screen.width, screen.height);
    const frames = recordFrames(container);

    await show(covers.next);

    await expect
      .poll(() => layersIn(container).map(({ src }) => src))
      .toEqual([pictures.next]);
    expect(
      (await fadesSoFar()).map(({ ms, from, to }) => [ms, from, to]),
    ).toEqual([[FAST_EFFECTS_MS, "0", "1"]]);
    expect(frames.every(showsWholeCover)).toBe(true);
  },
);

test("leaves only the whole replacement, its fade noted, when the crossfade is over before a frame tells of it", async () => {
  const { container, pictures, covers, show } = await showReplaceable();
  const ended = holdFade(pictures.next, container).then((fade) => {
    fade.finish();
  });

  await show(covers.next);
  await ended;

  await expect
    .poll(() => layersIn(container))
    .toEqual([
      { src: pictures.next, opacity: "1", isVeiled: false, isDrawn: true },
    ]);
  expect(await fadesSoFar()).toEqual([
    {
      name: "opacity",
      ms: FAST_EFFECTS_MS,
      easing: easingToken("effects"),
      from: "0",
      to: "1",
    },
  ]);
});

test("starts the crossfade only once the replacement has decoded", async () => {
  const { container, original, pictures, covers, show } =
    await showReplaceable();
  const decoded = Promise.withResolvers<undefined>();
  const decode = vi
    .spyOn(HTMLImageElement.prototype, "decode")
    .mockReturnValue(decoded.promise);

  await show(covers.next);
  await expect.poll(() => decode.mock.calls.length).toBe(1);
  await framesPass(recordFrames(container));

  expect(await fadesSoFar()).toEqual([]);
  expect(layersIn(container).map(({ src, opacity }) => [src, opacity])).toEqual(
    [
      [pictures.first, "1"],
      [pictures.next, "0"],
    ],
  );

  decoded.resolve(undefined);
  await expect.poll(() => original.isConnected).toBe(false);
  expect(await fadesSoFar()).toHaveLength(1);
});

test("keeps the current cover when its replacement can't be decoded", async () => {
  const { container, original, covers, show } = await showReplaceable();
  vi.spyOn(HTMLImageElement.prototype, "decode").mockRejectedValue(
    new DOMException("The source image cannot be decoded.", "EncodingError"),
  );

  await show(covers.next);
  await expect
    .poll(() => container.querySelector("[data-failed]"))
    .not.toBeNull();
  await framesPass(recordFrames(container));

  expect(original.isConnected && getComputedStyle(original).opacity).toBe("1");
  expect(await fadesSoFar()).toEqual([]);
});

test.each(["last", "first"] as const)(
  "goes on to the %s cover once a crossfade it interrupts has ended",
  async (newest) => {
    const { container, pictures, covers, show } = await showReplaceable();
    const frames = recordFrames(container);
    const held = holdFade(pictures.next, container);
    await show(covers.next);
    const fade = await held;

    await show(covers[newest]);
    await framesPass(frames);
    fade.play();

    await expect
      .poll(() => layersIn(container).map(({ src }) => src))
      .toEqual([pictures[newest]]);
    await framesPass(frames);
    expect(frames.filter((layers) => !showsWholeCover(layers))).toEqual([]);
    expect(cutShort).toBe(0);
    expect((await fadesSoFar()).map(({ from, to }) => [from, to])).toEqual([
      ["0", "1"],
      ["0", "1"],
    ]);
    expect(layersIn(container).map(({ opacity }) => opacity)).toEqual(["1"]);
  },
);

describe.each(["decode", "crossfade"] as const)("during the %s", (moment) => {
  async function replacing(): Promise<
    Awaited<ReturnType<typeof showReplaceable>> & { finish: () => void }
  > {
    const shown = await showReplaceable();
    if (moment === "crossfade") {
      const held = holdFade(shown.pictures.next, shown.container);
      await shown.show(shown.covers.next);
      const fade = await held;
      return {
        ...shown,
        finish: () => {
          fade.play();
        },
      };
    }
    const decoded = Promise.withResolvers<undefined>();
    const decode = vi
      .spyOn(HTMLImageElement.prototype, "decode")
      .mockReturnValue(decoded.promise);
    await shown.show(shown.covers.next);
    await expect.poll(() => decode.mock.calls.length).toBe(1);
    return {
      ...shown,
      finish: () => {
        decoded.resolve(undefined);
      },
    };
  }

  test("draws no cover on any frame after a stand-in takes its place", async () => {
    const { container, show, finish } = await replacing();
    expect(layersIn(container)).toHaveLength(2);

    await show({ kind: "standIn" });
    const frames = [layersIn(container)];
    const later = recordFrames(container);
    finish();
    await framesPass(later);

    expect([...frames, ...later].flat()).toEqual([]);
  });

  test("draws only the veiled replacement on every frame after the series is veiled", async () => {
    const { container, pictures, covers, show, finish } = await replacing();

    await show(covers.next, true);
    const frames = [layersIn(container)];
    const later = recordFrames(container);
    finish();
    await framesPass(later);

    for (const layers of [...frames, ...later]) {
      expect(layers).toEqual([
        expect.objectContaining({ src: pictures.next, isVeiled: true }),
      ]);
    }
    await show(covers.next);
    await expect
      .poll(() => layersIn(container))
      .toEqual([
        { src: pictures.next, opacity: "1", isVeiled: false, isDrawn: true },
      ]);
  });
});

test("draws a cover again elsewhere than an Android phone just as it was first drawn", async () => {
  const picture = newPicture();
  const first = await showCover(picture, TABLET);
  await loaded(first);

  const again = await showCover(picture, TABLET);

  expect(again.cloneNode().isEqualNode(first)).toBe(true);
  expect([again.loading, again.decoding]).toEqual(["lazy", "async"]);
});

test("remembers a cover drawn again longer than those drawn once since", async () => {
  const again = newPicture();
  await loaded(await showCover(again));
  for (let cover = 1; cover < REMEMBERED_COVERS_LIMIT; cover += 1) {
    shownCovers.note(`/covers/${String(cover)}`);
  }

  await showCover(again);
  shownCovers.note("/covers/one-more");

  expect(shownCovers.isHeld(again)).toBe(true);
});
