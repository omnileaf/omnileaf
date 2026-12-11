import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ARTWORK_WAIT_MS, loadAndroidArtwork } from "./android-artwork.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function never(): Promise<void> {
  return new Promise(() => undefined);
}

test("starts the app when Android's artwork fails to load, and reports it", async () => {
  const report = vi.fn();
  const failure = new Error("Failed to fetch dynamically imported module");

  await loadAndroidArtwork("android", () => Promise.reject(failure), report);

  expect(report).toHaveBeenCalledWith(failure);
});

test("stops waiting for Android's artwork after its bound", async () => {
  let isLoaded = false;
  const loading = loadAndroidArtwork("android", never, vi.fn()).then(() => {
    isLoaded = true;
  });

  await vi.advanceTimersByTimeAsync(ARTWORK_WAIT_MS - 1);
  expect(isLoaded).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await loading;

  expect(isLoaded).toBe(true);
});

test("still applies Android's artwork when it arrives after the bound", async () => {
  let isApplied = false;
  const late = (): Promise<void> =>
    new Promise((resolve) => {
      setTimeout(() => {
        isApplied = true;
        resolve();
      }, ARTWORK_WAIT_MS * 5);
    });

  const loading = loadAndroidArtwork("android", late, vi.fn());
  await vi.advanceTimersByTimeAsync(ARTWORK_WAIT_MS);
  await loading;
  expect(isApplied).toBe(false);
  await vi.advanceTimersByTimeAsync(ARTWORK_WAIT_MS * 4);

  expect(isApplied).toBe(true);
});

test("loads nothing on another platform", async () => {
  const load = vi.fn(never);

  await loadAndroidArtwork("ios", load, vi.fn());

  expect(load).not.toHaveBeenCalled();
});
