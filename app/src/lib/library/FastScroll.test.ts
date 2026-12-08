import { tick } from "svelte";
import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import FastScroll from "./FastScroll.svelte";

const SCREEN_HEIGHT = 400;
const SCREENS_OF_CONTENT = 10;
const HANDLE_GAP_PX = 2;
const MOVES_IN_ONE_FRAME = [4, 8, 12, 16];
const AWAY_AND_BACK = ["translateY(24px)", "none"];
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
const ANDROID_REST_MS = 1500;
const LONG_HOLD_MS = ANDROID_REST_MS * 4;

function screenDrawnMoving(): HTMLDivElement {
  const screen = document.createElement("div");
  screen.style.cssText = `block-size: ${String(SCREEN_HEIGHT)}px; overflow-y: auto; transform: translateX(-96px) scale(0.5)`;
  const content = document.createElement("div");
  content.style.blockSize = `${String(SCREEN_HEIGHT * SCREENS_OF_CONTENT)}px`;
  screen.append(content);
  document.body.append(screen);
  onTestFinished(() => {
    screen.remove();
  });
  return screen;
}

function emptyScreen(): HTMLDivElement {
  const screen = document.createElement("div");
  screen.style.cssText = `block-size: ${String(SCREEN_HEIGHT)}px; overflow-y: auto`;
  document.body.append(screen);
  onTestFinished(() => {
    screen.remove();
  });
  return screen;
}

function handleIn(screen: HTMLElement): Element | null {
  return screen.querySelector("[data-fast-scroll-handle]");
}

function restylesOf(element: Element): () => number {
  let restyles = 0;
  const watch = new MutationObserver((changes) => {
    restyles += changes.length;
  });
  watch.observe(element, { attributeFilter: ["style"] });
  onTestFinished(() => {
    watch.disconnect();
  });
  return () => restyles;
}

function nextFrame(): Promise<void> {
  return new Promise((drawn) => {
    requestAnimationFrame(() => {
      drawn();
    });
  });
}

async function shownHandleIn(screen: HTMLElement): Promise<Element> {
  await expect.poll(() => handleIn(screen)).not.toBeNull();
  const handle = handleIn(screen);
  if (handle === null) {
    throw new Error("no fast-scroll handle");
  }
  await nextFrame();
  return handle;
}

async function moveWithinOneFrame(
  screen: HTMLElement,
  transforms: readonly string[],
): Promise<void> {
  for (const transform of transforms) {
    screen.style.transform = transform;
    await tick();
  }
}

for (const ending of ["transitionend", "transitioncancel"]) {
  test(`puts its handle beside the screen once the screen's move ends with ${ending}`, async () => {
    const screen = screenDrawnMoving();
    await render(
      FastScroll,
      { total: 100, letterAt: () => "A" },
      { baseElement: screen },
    );
    await expect.poll(() => handleIn(screen)).not.toBeNull();

    screen.style.transform = "none";
    screen.dispatchEvent(
      new TransitionEvent(ending, { bubbles: true, propertyName: "transform" }),
    );

    await expect
      .poll(() => handleIn(screen)?.getBoundingClientRect().right)
      .toBe(screen.getBoundingClientRect().right - HANDLE_GAP_PX);
  });
}

test("puts its handle beside the screen once the screen is put back in place without a transition", async () => {
  const screen = screenDrawnMoving();
  await render(
    FastScroll,
    { total: 100, letterAt: () => "A" },
    { baseElement: screen },
  );
  await expect.poll(() => handleIn(screen)).not.toBeNull();

  screen.style.transform = "none";

  await expect
    .poll(() => handleIn(screen)?.getBoundingClientRect().right)
    .toBe(screen.getBoundingClientRect().right - HANDLE_GAP_PX);
});

test("restyles its handle once for many moves of its screen within one frame", async () => {
  const screen = screenDrawnMoving();
  screen.style.transform = "none";
  await render(
    FastScroll,
    { total: 100, letterAt: () => "A" },
    { baseElement: screen },
  );
  const restyles = restylesOf(await shownHandleIn(screen));

  await moveWithinOneFrame(
    screen,
    MOVES_IN_ONE_FRAME.map((down) => `translateY(${String(down)}px)`),
  );
  await nextFrame();
  await tick();

  expect(restyles()).toBe(1);
});

test("leaves its handle's style alone when its screen moves away and back within one frame", async () => {
  const screen = screenDrawnMoving();
  screen.style.transform = "none";
  await render(
    FastScroll,
    { total: 100, letterAt: () => "A" },
    { baseElement: screen },
  );
  const restyles = restylesOf(await shownHandleIn(screen));

  await moveWithinOneFrame(screen, AWAY_AND_BACK);
  await nextFrame();
  await tick();

  expect(restyles()).toBe(0);
});

test("offers its handle once the covers under it are measured, a frame after their count is known", async () => {
  const screen = emptyScreen();
  const { container } = await render(
    FastScroll,
    { total: 100, letterAt: () => "A" },
    { baseElement: screen },
  );
  const covers = document.createElement("div");
  container.append(covers);
  await nextFrame();
  expect(handleIn(screen)).toBeNull();

  covers.style.blockSize = `${String(SCREEN_HEIGHT * SCREENS_OF_CONTENT)}px`;

  await expect.poll(() => handleIn(screen)).not.toBeNull();
});

function scrollingScreen(): HTMLDivElement {
  const screen = document.createElement("div");
  screen.style.cssText = `block-size: ${String(SCREEN_HEIGHT)}px; overflow-y: auto`;
  const content = document.createElement("div");
  content.style.blockSize = `${String(SCREEN_HEIGHT * SCREENS_OF_CONTENT)}px`;
  screen.append(content);
  document.body.append(screen);
  onTestFinished(() => {
    screen.remove();
  });
  return screen;
}

async function thumbOn(
  platform: Platform,
  size: { readonly width: number; readonly height: number },
): Promise<{ screen: HTMLDivElement; handle: Element; thumb: Element }> {
  await page.viewport(size.width, size.height);
  followCorePlatform(platform);
  const screen = scrollingScreen();
  await render(
    FastScroll,
    { total: 100, letterAt: () => "A" },
    { baseElement: screen },
  );
  const handle = await shownHandleIn(screen);
  const thumb = handle.querySelector("span");
  if (thumb === null) {
    throw new Error("no fast-scroll thumb");
  }
  return { screen, handle, thumb };
}

function onTheTestClock(): void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
}

function drawnOpacity(thumb: Element): number {
  return Number(getComputedStyle(thumb).opacity);
}

function pressAt(handle: Element, type: "pointerdown" | "pointerup"): void {
  const box = handle.getBoundingClientRect();
  handle.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      pointerId: 1,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
    }),
  );
}

describe("on an Android phone", () => {
  afterEach(() => {
    delete document.documentElement.dataset.platform;
  });

  test("draws no thumb before the list is scrolled", async () => {
    const { thumb } = await thumbOn("android", PHONE);

    expect(drawnOpacity(thumb)).toBe(0);
  });

  test("shows the thumb while the list scrolls, then lets it go once the list rests", async () => {
    const { screen, thumb } = await thumbOn("android", PHONE);
    onTheTestClock();

    screen.scrollTop = SCREEN_HEIGHT;
    await expect.poll(() => drawnOpacity(thumb)).toBe(1);
    vi.advanceTimersByTime(ANDROID_REST_MS - 1);
    await tick();
    const shownJustBefore = drawnOpacity(thumb);
    vi.advanceTimersByTime(1);

    expect(shownJustBefore).toBe(1);
    await expect.poll(() => drawnOpacity(thumb)).toBe(0);
  });

  test("keeps the thumb shown while it is held, however long", async () => {
    const { handle, thumb } = await thumbOn("android", PHONE);
    onTheTestClock();

    pressAt(handle, "pointerdown");
    await expect.poll(() => drawnOpacity(thumb)).toBe(1);
    vi.advanceTimersByTime(LONG_HOLD_MS);
    await tick();

    expect(drawnOpacity(thumb)).toBe(1);
    pressAt(handle, "pointerup");
  });

  test("hands the unseen thumb to a drag that starts on it at the edge", async () => {
    const { handle, thumb } = await thumbOn("android", PHONE);
    const box = handle.getBoundingClientRect();

    expect(
      document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      ),
    ).toBe(handle);
    pressAt(handle, "pointerdown");

    await expect.poll(() => drawnOpacity(thumb)).toBe(1);
    pressAt(handle, "pointerup");
  });
});

describe("elsewhere", () => {
  afterEach(() => {
    delete document.documentElement.dataset.platform;
  });

  for (const [platform, size, where] of [
    ["android", TABLET, "an Android tablet"],
    ["ios", PHONE, "an iPhone"],
    ["windows", TABLET, "a desktop"],
  ] as const) {
    test(`draws the thumb at rest on ${where}`, async () => {
      const { thumb } = await thumbOn(platform, size);

      expect(drawnOpacity(thumb)).toBe(1);
    });
  }
});
