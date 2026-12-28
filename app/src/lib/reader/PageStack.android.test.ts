import { type ComponentProps, createRawSnippet, flushSync } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { BookPage, Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  opaqueChannels,
  ratioOf,
} from "../../../tests/components/contrast-ratio";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { EdgePage } from "./page-cells.ts";
import PageStack from "./PageStack.svelte";
import type { PageFit, ReaderBackground } from "./reader-settings.svelte.ts";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 900, height: 800 };
const NOTHING = createRawSnippet(() => ({ render: () => "<span></span>" }));
const PAGE: BookPage = {
  path: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="15"/>',
  )}` as BookPage["path"],
  thumbnail: "thumbnails/0" as BookPage["thumbnail"],
  size: { width: 1000, height: 1500 },
};
const UNREADABLE_PAGE: BookPage = {
  ...PAGE,
  path: "data:image/svg+xml,unreadable" as BookPage["path"],
};
const CLOSE_TO_ITS_GROUND = 1.2;

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  delete document.documentElement.dataset.platform;
});

async function showPageOn(
  background: ReaderBackground,
  platform: Platform = "android",
  size = PHONE,
  shownPage = PAGE,
) {
  Reflect.set(window, "__TAURI_INTERNALS__", { convertFileSrc: () => "" });
  followCorePlatform(platform);
  await page.viewport(size.width, size.height);
  const props: ComponentProps<typeof PageStack> = {
    pages: [shownPage],
    crop: "whole",
    shown: 0,
    spreads: [[0]],
    stripAt: 0,
    edges: [],
    fit: "screen",
    zoom: 1,
    isReversed: false,
    overlay: NOTHING,
    background,
    pageLight: undefined,
    bookTitle: "Sample Series 01",
    isBlank: false,
    slide: 0,
    isSettling: false,
    settle: "curve",
    startAt: undefined,
    showsLoadingAtOnce: false,
    isSliderHeld: false,
    cameTooLate: () => Promise.resolve(false),
    onNextPage: () => {},
    onFocusLeft: () => {},
    onShownReady: () => {},
    onSettled: () => {},
  };
  return render(PageStack, props);
}

function pageCell(): HTMLElement {
  const cell = document.querySelector('img[alt="Page 1"]')?.parentElement;
  if (cell === null || cell === undefined) {
    throw new Error("the page has no cell");
  }
  return cell;
}

function cellColour(): string {
  return getComputedStyle(pageCell()).backgroundColor;
}

function contrastWithTheWhiteGround(): number {
  return ratioOf(
    opaqueChannels([cellColour()]),
    opaqueChannels([resolvedColour("--reader-white", "backgroundColor")]),
  );
}

for (const background of ["black", "grey"] as const) {
  test(`keeps a page's dark cell on the ${background} background on an Android phone`, async () => {
    await showPageOn(background);

    expect(cellColour()).toBe(
      resolvedColour("--reader-page", "backgroundColor"),
    );
  });
}

test("draws a page's cell light on the white background on an Android phone", async () => {
  await showPageOn("white");

  expect(contrastWithTheWhiteGround()).toBeLessThan(CLOSE_TO_ITS_GROUND);
});

test("changes a page's cell with the background, never drawing the old colour", async () => {
  const screen = await showPageOn("black");
  const cell = pageCell();

  await screen.rerender({ background: "white" });
  flushSync();

  expect(getComputedStyle(cell).transitionDuration).toBe("0s");
  expect(contrastWithTheWhiteGround()).toBeLessThan(CLOSE_TO_ITS_GROUND);
});

for (const [name, platform, size] of [
  ["an iPhone", "ios", PHONE],
  ["an Android tablet", "android", TABLET],
  ["a Mac window", "macos", TABLET],
] as const) {
  test(`still draws a dark cell on the white background on ${name}, a difference from the designs held for now`, async () => {
    await showPageOn("white", platform, size);

    expect(cellColour()).toBe(
      resolvedColour("--reader-page", "backgroundColor"),
    );
  });
}

function framesWithFocusOnTheBody(): () => number {
  let frames = 0;
  let isWatching = true;
  const watch = (): void => {
    if (document.activeElement === document.body) {
      frames += 1;
    }
    if (isWatching) {
      requestAnimationFrame(watch);
    }
  };
  requestAnimationFrame(watch);
  return () => {
    isWatching = false;
    return frames;
  };
}

test("keeps focus on Try again after a retry that fails again, and never on the body between", async () => {
  await showPageOn("black", "android", PHONE, UNREADABLE_PAGE);
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect.element(tryAgain).toBeVisible();
  const button = tryAgain.element();
  if (!(button instanceof HTMLElement)) {
    throw new Error("Try again is not a button");
  }
  button.focus();
  const blurs: (EventTarget | null)[] = [];
  button.addEventListener("blur", (event) => {
    blurs.push(event.relatedTarget);
  });
  const stopWatching = framesWithFocusOnTheBody();

  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() =>
      document.querySelector('img[alt="Page 1"]')?.getAttribute("src"),
    )
    .toMatch(/retry=2$/u);
  await expect.element(page.getByText(/^Page 1 may be damaged/u)).toBeVisible();

  expect(document.activeElement).toBe(button);
  expect(blurs).toEqual([]);
  expect(stopWatching()).toBe(0);
});

const BOOK = [PAGE, PAGE, PAGE];
const SPREADS = BOOK.map((_, index) => [index]);
const NEXT_BOOK = createRawSnippet(() => ({
  render: () => "<span>Up next</span>",
}));

interface Turned {
  readonly moving: number;
  readonly easings: string[];
}

interface BookLook {
  readonly platform: Platform;
  readonly size: typeof PHONE;
  readonly fit: PageFit;
}

const ANDROID_PHONE: BookLook = {
  platform: "android",
  size: PHONE,
  fit: "screen",
};

async function showBook(
  at: number,
  pages: readonly BookPage[] = BOOK,
  edges: readonly EdgePage[] = [],
  look: BookLook = ANDROID_PHONE,
) {
  Reflect.set(window, "__TAURI_INTERNALS__", { convertFileSrc: () => "" });
  followCorePlatform(look.platform);
  await page.viewport(look.size.width, look.size.height);
  return render(PageStack, {
    pages,
    crop: "whole",
    shown: at,
    spreads: SPREADS,
    stripAt: at,
    edges,
    fit: look.fit,
    zoom: 1,
    isReversed: false,
    overlay: NOTHING,
    background: "black",
    pageLight: undefined,
    bookTitle: "Sample Series 01",
    isBlank: false,
    slide: 0,
    isSettling: false,
    settle: "spring",
    startAt: undefined,
    showsLoadingAtOnce: false,
    isSliderHeld: false,
    cameTooLate: () => Promise.resolve(false),
    onNextPage: () => {},
    onFocusLeft: () => {},
    onShownReady: () => {},
    onSettled: () => {},
  });
}

async function settledOrFailed(number: number): Promise<void> {
  await expect
    .poll(() => {
      const image = document.querySelector(`img[alt="Page ${String(number)}"]`);
      return image !== null && !image.classList.contains("invisible");
    })
    .toBe(true);
}

function slidingPages(): Animation[] {
  return document
    .getAnimations()
    .filter(
      (animation) =>
        !(animation instanceof CSSTransition) &&
        !(animation instanceof CSSAnimation) &&
        animation.effect instanceof KeyframeEffect &&
        animation.effect.getKeyframes().some((frame) => "translate" in frame),
    );
}

async function turnTo(
  shown: Awaited<ReturnType<typeof showBook>>,
  at: number,
): Promise<Turned> {
  await shown.rerender({ shown: at, stripAt: at, isSettling: true });
  await expect.poll(() => slidingPages().length).toBeGreaterThan(0);
  const moving = slidingPages();
  return {
    moving: moving.length,
    easings: [
      ...new Set(
        moving.map((animation) => String(animation.effect?.getTiming().easing)),
      ),
    ],
  };
}

const SPRING = /^linear\(/;
const EARLY_IN_THE_SETTLE = 0.1;
const CURVE = /^(cubic-bezier\(|ease)/;

test("settles a turn on the spring when a drawn page lies past the one it lands on", async () => {
  const shown = await showBook(0);
  await settledOrFailed(3);

  const turned = await turnTo(shown, 1);

  expect(turned.easings).toEqual([expect.stringMatching(SPRING)]);
});

test("settles a turn back onto the first page on the curve, as nothing lies before it", async () => {
  const shown = await showBook(1);
  await settledOrFailed(1);

  const turned = await turnTo(shown, 0);

  expect(turned.easings).toEqual([expect.stringMatching(CURVE)]);
});

test("settles a turn onto the last page on the curve when nothing follows it", async () => {
  const shown = await showBook(1);
  await settledOrFailed(3);

  const turned = await turnTo(shown, 2);

  expect(turned.easings).toEqual([expect.stringMatching(CURVE)]);
});

test("settles a turn onto the last page on the spring when Up next follows it", async () => {
  const shown = await showBook(1, BOOK, [{ at: 3, page: NEXT_BOOK }]);
  await settledOrFailed(3);

  const turned = await turnTo(shown, 2);

  expect(turned.easings).toEqual([expect.stringMatching(SPRING)]);
});

test("settles a turn on the curve while the page past it has not loaded", async () => {
  const shown = await showBook(0, [PAGE, PAGE, UNREADABLE_PAGE]);
  await settledOrFailed(2);

  const turned = await turnTo(shown, 1);

  expect(turned.easings).toEqual([expect.stringMatching(CURVE)]);
});

test("settles a turn made while the last one still slides on the curve over the slide time", async () => {
  const shown = await showBook(0, [PAGE, PAGE, PAGE, PAGE]);
  await shown.rerender({ spreads: [[0], [1], [2], [3]] });
  await settledOrFailed(4);
  await turnTo(shown, 1);
  for (const animation of slidingPages()) {
    animation.pause();
    animation.currentTime =
      Number(animation.effect?.getTiming().duration) * EARLY_IN_THE_SETTLE;
  }

  const runFrame = heldFrames();
  await shown.rerender({ shown: 2, stripAt: 2, isSettling: true });

  await expect
    .poll(() =>
      slidingPages().some((animation) => animation.playState === "running"),
    )
    .toBe(true);
  expect(
    slidingPages().map((animation) =>
      CURVE.test(String(animation.effect?.getTiming().easing)),
    ),
  ).not.toContain(false);
  expect(
    new Set(
      slidingPages().map((animation) =>
        Number(animation.effect?.getTiming().duration),
      ),
    ),
  ).toEqual(new Set([slideMs()]));
  for (const animation of slidingPages()) {
    animation.pause();
  }
  runFrame();
  runFrame();

  const visibleCells = [1, 2, 3, 4].filter(
    (number) => getComputedStyle(cellOf(number)).visibility === "visible",
  );
  expect(visibleCells).toEqual([1, 2, 3]);
  expect(getComputedStyle(cellOf(4)).visibility).toBe("hidden");
});

function slideMs(): number {
  return Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(
      "--transition-duration-slide",
    ),
  );
}

const LONG_BOOK = Array.from({ length: 8 }, () => PAGE);

async function landOn(
  shown: Awaited<ReturnType<typeof showBook>>,
  at: number,
): Promise<Turned> {
  const turned = await turnTo(shown, at);
  for (const animation of slidingPages()) {
    animation.finish();
  }
  await expect.poll(() => slidingPages().length).toBe(0);
  await settledOrFailed(at + 1);
  return turned;
}

test("settles a tap back on the curve when the page past it was let go while reading on, then on the spring once pages are drawn past", async () => {
  const shown = await showBook(0, LONG_BOOK);
  await shown.rerender({ spreads: LONG_BOOK.map((_, index) => [index]) });
  for (const at of [1, 2, 3, 4, 5]) {
    await landOn(shown, at);
  }
  await expect
    .poll(() => document.querySelector('img[alt="Page 4"]'))
    .toBeNull();

  const back = await landOn(shown, 4);
  await settledOrFailed(4);
  await settledOrFailed(7);
  const onward = await turnTo(shown, 5);

  expect(back.easings).toEqual([expect.stringMatching(CURVE)]);
  expect(onward.easings).toEqual([expect.stringMatching(SPRING)]);
});

function cellOf(number: number): HTMLElement {
  const cell = document.querySelector(`img[alt="Page ${String(number)}"]`)
    ?.parentElement?.parentElement;
  if (cell === null || cell === undefined) {
    throw new Error(`page ${String(number)} has no cell`);
  }
  return cell;
}

function isDrawnInView(number: number): boolean {
  return (
    document
      .querySelector(`img[alt="Page ${String(number)}"]`)
      ?.hasAttribute("data-decoded") === true
  );
}

/** Holds every animation frame the page asks for until the test runs it, so a turn can start a set number of frames after another. */
function heldFrames(): () => void {
  const waiting = new Map<number, FrameRequestCallback>();
  let lastId = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    lastId += 1;
    waiting.set(lastId, callback);
    return lastId;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    waiting.delete(id);
  });
  return () => {
    const due = [...waiting.values()];
    waiting.clear();
    for (const callback of due) {
      callback(performance.now());
    }
    flushSync();
  };
}

function isDrawnOffScreen(number: number): boolean {
  const cell = cellOf(number);
  const box = cell.getBoundingClientRect();
  const style = getComputedStyle(cell);
  return (
    style.visibility === "visible" &&
    style.willChange === "transform" &&
    (box.left >= innerWidth || box.right <= 0)
  );
}

function isDecoded(number: number): boolean {
  const image = document.querySelector(`img[alt="Page ${String(number)}"]`);
  return (
    image instanceof HTMLImageElement &&
    image.complete &&
    image.naturalWidth > 0 &&
    getComputedStyle(image).visibility === "visible"
  );
}

test("draws the next and the previous page off screen before a turn on an Android phone", async () => {
  await showBook(1);
  await settledOrFailed(1);
  await settledOrFailed(3);

  await expect
    .poll(() => [isDrawnOffScreen(1), isDrawnOffScreen(3)])
    .toEqual([true, true]);
  expect([isDecoded(1), isDecoded(3)]).toEqual([true, true]);
  await expect
    .poll(() => [isDrawnInView(1), isDrawnInView(3)])
    .toEqual([true, true]);
});

test("shows the next page drawn off screen at once on a turn, without decoding it again", async () => {
  const shown = await showBook(1);
  await expect.poll(() => isDrawnOffScreen(3)).toBe(true);
  await expect.poll(() => isDrawnInView(3)).toBe(true);
  const decodes = vi.spyOn(HTMLImageElement.prototype, "decode");
  const next = document.querySelector('img[alt="Page 3"]');

  await shown.rerender({ shown: 2, stripAt: 2 });
  flushSync();

  expect(getComputedStyle(cellOf(3)).visibility).toBe("visible");
  expect(next?.hasAttribute("data-decoded")).toBe(true);
  expect(decodes.mock.contexts).not.toContain(next);
});

test("keeps pages read ahead beyond the next one hidden on an Android phone", async () => {
  const shown = await showBook(0, LONG_BOOK);
  await shown.rerender({ spreads: LONG_BOOK.map((_, index) => [index]) });
  await settledOrFailed(4);

  expect(getComputedStyle(cellOf(3)).visibility).toBe("hidden");
  expect(getComputedStyle(cellOf(4)).visibility).toBe("hidden");
});

function pagesAskedFor(): number[] {
  return [...document.querySelectorAll("img[alt^='Page ']")]
    .filter((image) => image.hasAttribute("src"))
    .map((image) => Number(image.getAttribute("alt")?.slice("Page ".length)));
}

/** Keeps every page image from decoding until the test lets them go. */
function heldDecodes(): () => void {
  const decode = Promise.withResolvers<undefined>();
  vi.spyOn(HTMLImageElement.prototype, "decode").mockReturnValue(
    decode.promise,
  );
  return () => {
    decode.resolve(undefined);
  };
}

async function showLongBook(at: number) {
  const shown = await showBook(at, LONG_BOOK);
  await shown.rerender({ spreads: LONG_BOOK.map((_, index) => [index]) });
  return shown;
}

test("asks for a page jumped to alone, and for the pages around it once it has decoded", async () => {
  const shown = await showLongBook(0);
  await settledOrFailed(3);
  const letDecode = heldDecodes();

  await shown.rerender({ shown: 6, stripAt: 6 });
  await expect.poll(() => pagesAskedFor()).toContain(7);
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);

  expect(pagesAskedFor().filter((number) => number > 5)).toEqual([7]);

  letDecode();
  await expect
    .poll(() => pagesAskedFor())
    .toEqual(expect.arrayContaining([6, 7, 8]));
});

test("asks for the page ahead while the page turned to still decodes", async () => {
  const shown = await showLongBook(0);
  await settledOrFailed(1);
  await settledOrFailed(2);
  await settledOrFailed(3);
  await settledOrFailed(4);
  heldDecodes();

  await shown.rerender({ shown: 4, stripAt: 4 });

  await expect.poll(() => pagesAskedFor()).toContain(6);
});

test("keeps the next page hidden while its image has not decoded", async () => {
  await showBook(0, [PAGE, UNREADABLE_PAGE, PAGE]);
  await expect
    .poll(() => {
      const image = document.querySelector('img[alt="Page 2"]');
      return (
        image instanceof HTMLImageElement &&
        image.complete &&
        image.src.endsWith("retry=1")
      );
    })
    .toBe(true);

  expect(getComputedStyle(cellOf(2)).visibility).toBe("hidden");
});

for (const [name, platform, size] of [
  ["an iPhone", "ios", PHONE],
  ["an Android tablet", "android", TABLET],
] as const) {
  test(`keeps the next page hidden until it slides in on ${name}`, async () => {
    await showBook(0, BOOK, [], { platform, size, fit: "screen" });
    await settledOrFailed(2);

    expect(getComputedStyle(cellOf(2)).visibility).toBe("hidden");
  });
}

test("turns onto a page that fits the screen without scrolling to its top", async () => {
  const shown = await showBook(0);
  await settledOrFailed(2);
  const scrolls = vi.spyOn(Element.prototype, "scrollTo");

  await shown.rerender({ shown: 1, stripAt: 1 });

  expect(
    document
      .querySelector("[data-shown-page]")
      ?.getAttribute("data-shown-page"),
  ).toBe("2");
  expect(scrolls).not.toHaveBeenCalled();
});

test("still starts a page fitted to the width at its top on a turn", async () => {
  const shown = await showBook(0, BOOK, [], { ...ANDROID_PHONE, fit: "width" });
  await settledOrFailed(2);
  const scrolls = vi.spyOn(Element.prototype, "scrollTo");

  await shown.rerender({ shown: 1, stripAt: 1 });

  expect(scrolls).toHaveBeenCalledWith({ top: 0, left: 0 });
});

test("starts the next fitted page at its top when turning from a zoomed and panned page", async () => {
  const shown = await showBook(0);
  await settledOrFailed(1);
  await shown.rerender({ zoom: 3 });
  const scroller = document.querySelector("[data-shown-page]");
  if (scroller === null) {
    throw new Error("the page has no scroller");
  }
  scroller.scrollTo({ top: 120, left: 120 });
  expect(scroller.scrollTop).toBe(120);
  expect(scroller.scrollLeft).toBe(120);
  const scrolls = vi.spyOn(scroller, "scrollTo");

  await shown.rerender({ shown: 1, stripAt: 1, zoom: 1 });

  expect(scrolls).toHaveBeenCalledWith({ top: 0, left: 0 });
  expect(scroller.scrollTop).toBe(0);
  expect(scroller.scrollLeft).toBe(0);
});

test("holds the old page until entry decode if the next page has not finished painting off screen", async () => {
  const runFrame = heldFrames();
  const shown = await showBook(1);
  await settledOrFailed(2);
  await settledOrFailed(3);
  runFrame();
  runFrame();
  runFrame();
  expect(isDrawnOffScreen(3)).toBe(true);
  expect(isDrawnInView(3)).toBe(false);
  const next = document.querySelector('img[alt="Page 3"]');
  if (!(next instanceof HTMLImageElement)) {
    throw new Error("the next page has no image");
  }
  const entryDecode = Promise.withResolvers<undefined>();
  const decodes = vi.spyOn(next, "decode").mockReturnValue(entryDecode.promise);

  await shown.rerender({ shown: 2, stripAt: 2 });
  runFrame();
  runFrame();

  expect(getComputedStyle(cellOf(3)).visibility).toBe("hidden");
  expect(getComputedStyle(cellOf(2)).visibility).toBe("visible");
  expect(isDrawnInView(3)).toBe(false);
  expect(decodes).toHaveBeenCalled();

  entryDecode.resolve(undefined);
  await expect.poll(() => isDrawnInView(3)).toBe(true);
  expect(getComputedStyle(cellOf(3)).visibility).toBe("visible");
  expect(getComputedStyle(cellOf(2)).visibility).toBe("hidden");
});

test("draws nothing ahead two pages at a time on an Android phone", async () => {
  const shown = await showBook(0, [PAGE, PAGE, PAGE, PAGE, PAGE]);
  await shown.rerender({ spreads: [[0], [1, 2], [3, 4]] });
  await settledOrFailed(2);
  await settledOrFailed(3);

  expect(getComputedStyle(cellOf(2)).visibility).toBe("hidden");
  expect(getComputedStyle(cellOf(2)).willChange).toBe("auto");
});
