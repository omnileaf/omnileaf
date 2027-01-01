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
const FADE_MS = 150;
const FAINT = 0.1;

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

function drawn(handle: Element): number {
  const style = getComputedStyle(handle);
  return style.visibility === "visible" ? Number(style.opacity) : 0;
}

function centreOf(element: Element): { x: number; y: number } {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function takesTouchAtItsPlace(handle: Element): boolean {
  const { x, y } = centreOf(handle);
  return handle.contains(document.elementFromPoint(x, y));
}

function pressAt(handle: Element, type: "pointerdown" | "pointerup"): void {
  const { x, y } = centreOf(handle);
  handle.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      pointerId: 1,
      clientX: x,
      clientY: y,
    }),
  );
}

function holdFadeAt(handle: Element, elapsedMs: number): void {
  for (const fade of handle.getAnimations()) {
    fade.pause();
    fade.currentTime = elapsedMs;
  }
}

async function settled(handle: Element): Promise<number> {
  await tick();
  for (const fade of handle.getAnimations()) {
    fade.finish();
  }
  await nextFrame();
  await tick();
  return drawn(handle);
}

function scrolled(screen: HTMLElement): Promise<void> {
  return new Promise((done) => {
    screen.addEventListener(
      "scroll",
      () => {
        done();
      },
      { once: true },
    );
  });
}

async function moveTo(screen: HTMLElement, top: number): Promise<void> {
  const moved = scrolled(screen);
  screen.scrollTop = top;
  await moved;
  await tick();
}

test("moves its handle in the very frame its list moves in", async () => {
  const { screen, handle } = await thumbOn("windows", TABLET);
  const start = handle.getBoundingClientRect().top;
  const travelled: number[] = [];

  for (const share of [0.25, 0.5, 1]) {
    const moved = scrolled(screen);
    screen.scrollTop = (screen.scrollHeight - screen.clientHeight) * share;
    await moved;
    await nextFrame();
    await tick();
    travelled.push(handle.getBoundingClientRect().top - start);
  }

  const track = travelled.at(-1) ?? 0;
  expect(track).toBeGreaterThan(SCREEN_HEIGHT / 4);
  expect(travelled).toEqual([track / 4, track / 2, track]);
});

const PERSON_INPUTS = {
  touch: {
    start: (screen: HTMLElement) =>
      screen.dispatchEvent(new TouchEvent("touchstart", { bubbles: true })),
    end: (screen: HTMLElement) =>
      screen.dispatchEvent(new TouchEvent("touchend", { bubbles: true })),
  },
  "mouse wheel": {
    start: (screen: HTMLElement) =>
      screen.dispatchEvent(
        new WheelEvent("wheel", { bubbles: true, deltaY: SCREEN_HEIGHT }),
      ),
    end: () => undefined,
  },
  "Page Down key": {
    start: (screen: HTMLElement) =>
      screen.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "PageDown" }),
      ),
    end: () => undefined,
  },
} as const;

describe("on an Android phone", () => {
  afterEach(() => {
    delete document.documentElement.dataset.platform;
  });

  test("draws no thumb before the list is scrolled, and lets a touch at its place reach the list", async () => {
    const { handle } = await thumbOn("android", PHONE);

    expect({
      drawn: await settled(handle),
      takes: takesTouchAtItsPlace(handle),
    }).toEqual({ drawn: 0, takes: false });
  });

  test("leaves the thumb hidden when the list is put back in place with no one touching it", async () => {
    const { screen, handle } = await thumbOn("android", PHONE);

    await moveTo(screen, SCREEN_HEIGHT);

    expect(await settled(handle)).toBe(0);
  });

  test("leaves the thumb hidden when a tap that scrolls nothing is followed by a scroll the app makes", async () => {
    const { screen, handle } = await thumbOn("android", PHONE);

    pressAt(screen, "pointerdown");
    pressAt(screen, "pointerup");
    await moveTo(screen, SCREEN_HEIGHT);

    expect(await settled(handle)).toBe(0);
  });

  for (const [input, { start, end }] of Object.entries(PERSON_INPUTS)) {
    test(`shows the thumb while a ${input} scrolls the list, then lets it go once the list rests`, async () => {
      const { screen, handle } = await thumbOn("android", PHONE);
      onTheTestClock();

      start(screen);
      await moveTo(screen, SCREEN_HEIGHT);
      end(screen);
      const scrolling = await settled(handle);
      vi.advanceTimersByTime(ANDROID_REST_MS - 1);
      const justBefore = await settled(handle);
      vi.advanceTimersByTime(1);

      expect({ scrolling, justBefore, rested: await settled(handle) }).toEqual({
        scrolling: 1,
        justBefore: 1,
        rested: 0,
      });
    });
  }

  test("keeps the thumb through a fling that goes on after the finger lifts", async () => {
    const { screen, handle } = await thumbOn("android", PHONE);
    onTheTestClock();

    PERSON_INPUTS.touch.start(screen);
    await moveTo(screen, SCREEN_HEIGHT);
    PERSON_INPUTS.touch.end(screen);
    vi.advanceTimersByTime(ANDROID_REST_MS - 1);
    await moveTo(screen, SCREEN_HEIGHT * 2);
    vi.advanceTimersByTime(ANDROID_REST_MS - 1);

    expect(await settled(handle)).toBe(1);
  });

  test("forgets the person once the list rests, so a place the app restores later leaves the thumb hidden", async () => {
    const { screen, handle } = await thumbOn("android", PHONE);
    onTheTestClock();

    PERSON_INPUTS["mouse wheel"].start(screen);
    await moveTo(screen, SCREEN_HEIGHT);
    await moveTo(screen, SCREEN_HEIGHT * 2);
    vi.advanceTimersByTime(ANDROID_REST_MS);
    const rested = await settled(handle);
    await moveTo(screen, SCREEN_HEIGHT * 3);

    expect({ rested, restored: await settled(handle) }).toEqual({
      rested: 0,
      restored: 0,
    });
  });

  test("hands the thumb to a drag from the moment it starts to show until it has gone", async () => {
    const { screen, handle } = await thumbOn("android", PHONE);
    onTheTestClock();

    PERSON_INPUTS["mouse wheel"].start(screen);
    await moveTo(screen, SCREEN_HEIGHT);
    holdFadeAt(handle, 1);
    const showing = {
      faint: drawn(handle) < FAINT,
      takes: takesTouchAtItsPlace(handle),
    };
    await settled(handle);
    vi.advanceTimersByTime(ANDROID_REST_MS);
    await tick();
    holdFadeAt(handle, FADE_MS - 1);
    const going = {
      faint: drawn(handle) < FAINT,
      takes: takesTouchAtItsPlace(handle),
    };
    await settled(handle);

    expect({ showing, going, gone: takesTouchAtItsPlace(handle) }).toEqual({
      showing: { faint: true, takes: true },
      going: { faint: true, takes: true },
      gone: false,
    });
  });

  test("forgets a touch whose node the list removed mid-drag, so a scroll the app makes later leaves the thumb hidden", async () => {
    const { screen, handle } = await thumbOn("android", PHONE);
    onTheTestClock();
    const cover = document.createElement("div");
    screen.firstElementChild?.append(cover);

    cover.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    await moveTo(screen, SCREEN_HEIGHT);
    cover.remove();
    cover.dispatchEvent(new TouchEvent("touchend", { bubbles: true }));
    vi.advanceTimersByTime(ANDROID_REST_MS);
    const rested = await settled(handle);
    await moveTo(screen, SCREEN_HEIGHT * 2);

    expect({ rested, restored: await settled(handle) }).toEqual({
      rested: 0,
      restored: 0,
    });
  });

  test("takes no touch once its screen comes back after being hidden mid-fade", async () => {
    const { screen, handle } = await thumbOn("android", PHONE);
    onTheTestClock();
    PERSON_INPUTS["mouse wheel"].start(screen);
    await moveTo(screen, SCREEN_HEIGHT);
    await settled(handle);

    vi.advanceTimersByTime(ANDROID_REST_MS);
    await tick();
    holdFadeAt(handle, 1);
    screen.style.display = "none";
    await nextFrame();
    await tick();
    screen.style.display = "";
    await nextFrame();
    await tick();

    expect({
      fades: handle.getAnimations().length,
      drawn: drawn(handle),
      takes: takesTouchAtItsPlace(handle),
    }).toEqual({ fades: 0, drawn: 0, takes: false });
  });

  test("shows and lets go of the thumb with no fade when motion is removed, and takes no touch once gone", async () => {
    document.documentElement.dataset.systemMotion = "removed";
    onTestFinished(() => {
      delete document.documentElement.dataset.systemMotion;
    });
    const { screen, handle } = await thumbOn("android", PHONE);
    onTheTestClock();

    PERSON_INPUTS["mouse wheel"].start(screen);
    await moveTo(screen, SCREEN_HEIGHT);
    const shown = {
      fades: handle.getAnimations().length,
      drawn: drawn(handle),
      takes: takesTouchAtItsPlace(handle),
    };
    vi.advanceTimersByTime(ANDROID_REST_MS);
    await tick();
    const gone = {
      fades: handle.getAnimations().length,
      drawn: drawn(handle),
      takes: takesTouchAtItsPlace(handle),
    };

    expect({ shown, gone }).toEqual({
      shown: { fades: 0, drawn: 1, takes: true },
      gone: { fades: 0, drawn: 0, takes: false },
    });
  });

  test("keeps the thumb shown while it is held, however long", async () => {
    const { screen, handle } = await thumbOn("android", PHONE);
    onTheTestClock();
    PERSON_INPUTS["mouse wheel"].start(screen);
    await moveTo(screen, SCREEN_HEIGHT);

    pressAt(handle, "pointerdown");
    vi.advanceTimersByTime(LONG_HOLD_MS);

    expect(await settled(handle)).toBe(1);
    pressAt(handle, "pointerup");
  });
});

test("draws no thumb at rest on an Android tablet", async () => {
  const { handle } = await thumbOn("android", TABLET);

  expect({
    drawn: drawn(handle),
    takes: takesTouchAtItsPlace(handle),
  }).toEqual({ drawn: 0, takes: false });
});

describe("elsewhere", () => {
  afterEach(() => {
    delete document.documentElement.dataset.platform;
  });

  for (const [platform, size, where] of [
    ["ios", PHONE, "an iPhone"],
    ["windows", TABLET, "a desktop"],
  ] as const) {
    test(`draws the thumb at rest on ${where}`, async () => {
      const { handle } = await thumbOn(platform, size);

      expect({
        drawn: drawn(handle),
        takes: takesTouchAtItsPlace(handle),
      }).toEqual({ drawn: 1, takes: true });
    });
  }
});

async function heldThumbOn(
  platform: Platform,
  size: { readonly width: number; readonly height: number },
) {
  const { screen, handle, thumb } = await thumbOn(platform, size);
  pressAt(handle, "pointerdown");
  await tick();
  const letter = screen.querySelector("[data-fast-scroll-letter]");
  if (letter === null) {
    throw new Error("no letter beside the held thumb");
  }
  const style = getComputedStyle(letter);
  const edge = screen.getBoundingClientRect().right;
  const held = {
    edgeGap: edge - thumb.getBoundingClientRect().right,
    grabGap: edge - handle.getBoundingClientRect().right,
    bubbleGap: edge - letter.getBoundingClientRect().right,
    letter: `${style.fontSize}/${style.lineHeight}`,
  };
  pressAt(handle, "pointerup");
  return held;
}

const HELD_THUMBS = [
  [
    "android",
    PHONE,
    "an Android phone",
    { edgeGap: 4, grabGap: 0, bubbleGap: 24, letter: "28px/36px" },
  ],
  [
    "android",
    TABLET,
    "an Android tablet",
    { edgeGap: 4, grabGap: 0, bubbleGap: 24, letter: "28px/36px" },
  ],
  [
    "ios",
    PHONE,
    "an iPhone",
    { edgeGap: 2, grabGap: 2, bubbleGap: 26, letter: "20px/28px" },
  ],
  [
    "windows",
    TABLET,
    "a desktop",
    { edgeGap: 2, grabGap: 2, bubbleGap: 26, letter: "20px/28px" },
  ],
] as const;

describe("the held thumb", () => {
  afterEach(() => {
    delete document.documentElement.dataset.platform;
  });

  for (const [platform, size, where, held] of HELD_THUMBS) {
    test(`sets its letter ${held.letter} on ${where}`, async () => {
      expect((await heldThumbOn(platform, size)).letter).toBe(held.letter);
    });

    test(`sits ${String(held.edgeGap)} px from the screen's edge on ${where}`, async () => {
      expect((await heldThumbOn(platform, size)).edgeGap).toBe(held.edgeGap);
    });

    test(`takes a grab ${String(held.grabGap)} px from the screen's edge on ${where}`, async () => {
      expect((await heldThumbOn(platform, size)).grabGap).toBe(held.grabGap);
    });

    test(`sets its letter ${String(held.bubbleGap)} px from the screen's edge on ${where}`, async () => {
      expect((await heldThumbOn(platform, size)).bubbleGap).toBe(
        held.bubbleGap,
      );
    });
  }
});

test("grabs the thumb from a touch on the screen's outermost pixel on an Android phone", async () => {
  const { screen, handle, thumb } = await thumbOn("android", PHONE);
  PERSON_INPUTS["mouse wheel"].start(screen);
  await moveTo(screen, SCREEN_HEIGHT);
  await settled(handle);

  const middle = centreOf(thumb).y;
  const outermost = document.elementFromPoint(
    screen.getBoundingClientRect().right - 1,
    middle,
  );

  expect(handle.contains(outermost)).toBe(true);
});
