import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { FOLDERS_WAIT_MS, FoldersWait } from "./folders-wait.ts";
import { SkeletonDelay } from "./skeleton-delay.svelte.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function waiting(wait: FoldersWait): { readonly isOver: () => boolean } {
  let isOver = false;
  void wait.untilOver().then(() => {
    isOver = true;
  });
  return { isOver: () => isOver };
}

test("lasts until the folders are known", async () => {
  const wait = new FoldersWait(new SkeletonDelay());
  const covers = waiting(wait);
  await vi.advanceTimersByTimeAsync(FOLDERS_WAIT_MS - 1);
  const wasOver = covers.isOver();

  wait.end();
  await vi.advanceTimersByTimeAsync(0);

  expect([wasOver, covers.isOver()]).toEqual([false, true]);
});

test("ends by itself, counted from the first covers that were ready", async () => {
  const wait = new FoldersWait(new SkeletonDelay());
  await vi.advanceTimersByTimeAsync(FOLDERS_WAIT_MS);
  const first = waiting(wait);
  await vi.advanceTimersByTimeAsync(FOLDERS_WAIT_MS - 1);
  const second = waiting(wait);
  const wereOver = [first.isOver(), second.isOver()];

  await vi.advanceTimersByTimeAsync(1);

  expect(wereOver).toEqual([false, false]);
  expect([first.isOver(), second.isOver()]).toEqual([true, true]);
});

test("holds nothing back once it has ended", async () => {
  const wait = new FoldersWait(new SkeletonDelay());
  wait.end();

  const covers = waiting(wait);
  await vi.advanceTimersByTimeAsync(0);

  expect(covers.isOver()).toBe(true);
});

test("brings no skeleton for covers that are ready", async () => {
  const skeleton = new SkeletonDelay();
  skeleton.wait();
  const wait = new FoldersWait(skeleton);
  waiting(wait);

  await vi.advanceTimersByTimeAsync(FOLDERS_WAIT_MS);

  expect(skeleton.isDue).toBe(false);
});
