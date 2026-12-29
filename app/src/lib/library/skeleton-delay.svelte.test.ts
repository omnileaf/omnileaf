import { afterEach, expect, test, vi } from "vitest";

import { SKELETON_DELAY_MS, SkeletonDelay } from "./skeleton-delay.svelte";

afterEach(() => {
  vi.useRealTimers();
});

test("holds the skeleton back until the delay has passed", () => {
  vi.useFakeTimers();
  const delay = new SkeletonDelay();
  delay.wait();

  vi.advanceTimersByTime(SKELETON_DELAY_MS - 1);
  const isDueBefore = delay.isDue;
  vi.advanceTimersByTime(1);

  expect([isDueBefore, delay.isDue]).toEqual([false, true]);
});

test("never lets the skeleton show once it stops waiting", () => {
  vi.useFakeTimers();
  const delay = new SkeletonDelay();
  const stop = delay.wait();

  stop();
  vi.advanceTimersByTime(SKELETON_DELAY_MS);

  expect(delay.isDue).toBe(false);
});

test("lets the skeleton show at once once it is due now", () => {
  const delay = new SkeletonDelay();

  delay.dueNow();

  expect(delay.isDue).toBe(true);
});

test("begins the delay over once it is paused no longer", async () => {
  vi.useFakeTimers();
  const over = Promise.withResolvers<undefined>();
  const delay = new SkeletonDelay();
  delay.wait();

  const paused = delay.pausedUntil(over.promise);
  vi.advanceTimersByTime(SKELETON_DELAY_MS);
  const isDueWhilePaused = delay.isDue;
  over.resolve(undefined);
  await paused;
  vi.advanceTimersByTime(SKELETON_DELAY_MS - 1);
  const isDueBefore = delay.isDue;
  vi.advanceTimersByTime(1);

  expect([isDueWhilePaused, isDueBefore, delay.isDue]).toEqual([
    false,
    false,
    true,
  ]);
});

test("keeps a skeleton that already shows through a pause", () => {
  const delay = new SkeletonDelay();
  delay.dueNow();

  void delay.pausedUntil(new Promise(() => undefined));

  expect(delay.isDue).toBe(true);
});

test("never lets the skeleton show when it stops waiting during a pause", async () => {
  vi.useFakeTimers();
  const over = Promise.withResolvers<undefined>();
  const delay = new SkeletonDelay();
  const stop = delay.wait();

  const paused = delay.pausedUntil(over.promise);
  stop();
  over.resolve(undefined);
  await paused;
  vi.advanceTimersByTime(SKELETON_DELAY_MS);

  expect(delay.isDue).toBe(false);
});
