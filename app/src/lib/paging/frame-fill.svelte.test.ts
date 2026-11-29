import { flushSync } from "svelte";
import { expect, test } from "vitest";

import { type FillClock, FrameFill } from "./frame-fill.svelte.ts";

const FAST_ITEM_MS = 3;
const SLOW_ITEM_MS = 40;

class HeldFrames implements FillClock {
  #at = 0;
  #waiting = new Map<number, () => void>();
  #frames = 0;

  constructor(private readonly msPerItem: number) {}

  readonly now = (): number => {
    const at = this.#at;
    this.#at += this.msPerItem;
    return at;
  };

  readonly nextFrame = (fill: () => void): number => {
    this.#frames += 1;
    this.#waiting.set(this.#frames, fill);
    return this.#frames;
  };

  readonly cancel = (frame: number): void => {
    this.#waiting.delete(frame);
  };

  get isWaiting(): boolean {
    return this.#waiting.size > 0;
  }

  drawFrame(): void {
    const fills = [...this.#waiting.values()];
    this.#waiting.clear();
    for (const fill of fills) {
      fill();
    }
  }
}

function fillOf(first: number, frames: HeldFrames, isHeldAtFirst = false) {
  let total = $state(first);
  let isHeld = $state(isHeldAtFirst);
  let fill: FrameFill | undefined;
  const stop = $effect.root(() => {
    fill = new FrameFill({ total: () => total, isHeld: () => isHeld }, frames);
  });
  flushSync();
  return {
    shown: () => fill?.shown,
    grow: (to: number) => {
      total = to;
      flushSync();
    },
    hold: (held: boolean) => {
      isHeld = held;
      flushSync();
    },
    stop,
  };
}

test("shows nothing of a list until the next frame", () => {
  const frames = new HeldFrames(FAST_ITEM_MS);

  const fill = fillOf(5, frames);

  expect(fill.shown()).toBe(0);
  fill.stop();
});

test("shows as many items in a frame as half its time allows", () => {
  const frames = new HeldFrames(FAST_ITEM_MS);
  const fill = fillOf(5, frames);

  frames.drawFrame();

  expect(fill.shown()).toBe(3);
  fill.stop();
});

test("shows the rest of the list in the frames after", () => {
  const frames = new HeldFrames(FAST_ITEM_MS);
  const fill = fillOf(5, frames);

  frames.drawFrame();
  frames.drawFrame();

  expect(fill.shown()).toBe(5);
  expect(frames.isWaiting).toBe(false);
});

test("shows one item a frame when each item takes longer than a frame", () => {
  const frames = new HeldFrames(SLOW_ITEM_MS);
  const fill = fillOf(3, frames);

  frames.drawFrame();
  const afterOne = fill.shown();
  frames.drawFrame();

  expect([afterOne, fill.shown()]).toEqual([1, 2]);
  fill.stop();
});

test("never shows more items than the list holds", () => {
  const frames = new HeldFrames(FAST_ITEM_MS);
  const fill = fillOf(5, frames);
  frames.drawFrame();
  frames.drawFrame();

  fill.grow(2);

  expect(fill.shown()).toBe(2);
  fill.stop();
});

test("fills in items that come after the list was shown", () => {
  const frames = new HeldFrames(FAST_ITEM_MS);
  const fill = fillOf(2, frames);
  frames.drawFrame();

  fill.grow(4);
  frames.drawFrame();

  expect(fill.shown()).toBe(4);
  fill.stop();
});

test("shows nothing while held", () => {
  const frames = new HeldFrames(FAST_ITEM_MS);
  const fill = fillOf(5, frames, true);

  frames.drawFrame();

  expect([fill.shown(), frames.isWaiting]).toEqual([0, false]);
  fill.stop();
});

test("fills from the frame after it is let go", () => {
  const frames = new HeldFrames(FAST_ITEM_MS);
  const fill = fillOf(5, frames, true);

  fill.hold(false);
  frames.drawFrame();

  expect(fill.shown()).toBe(3);
  fill.stop();
});

test("keeps the items it shows when held again", () => {
  const frames = new HeldFrames(FAST_ITEM_MS);
  const fill = fillOf(5, frames);
  frames.drawFrame();

  fill.hold(true);
  frames.drawFrame();

  expect(fill.shown()).toBe(3);
  fill.stop();
});

test("stops filling once it is gone", () => {
  const frames = new HeldFrames(FAST_ITEM_MS);
  const fill = fillOf(5, frames);

  fill.stop();

  expect(frames.isWaiting).toBe(false);
});
