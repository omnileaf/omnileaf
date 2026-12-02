import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { isReleaseOfHold, noteHeld } from "./held-pick.ts";

const LATE_RELEASE_MS = 1_500;

function pointerDown(): void {
  document.body.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  pointerDown();
  vi.useRealTimers();
});

test("swallows the click that releases a hold, however late it comes", () => {
  noteHeld("series-1");

  vi.advanceTimersByTime(LATE_RELEASE_MS);

  expect(isReleaseOfHold("series-1")).toBe(true);
});

test("lets the next click on the same item through", () => {
  noteHeld("series-1");
  isReleaseOfHold("series-1");

  expect(isReleaseOfHold("series-1")).toBe(false);
});

test("lets a click through once a pointer has gone down after the hold", () => {
  noteHeld("series-1");

  pointerDown();

  expect(isReleaseOfHold("series-1")).toBe(false);
});

test("lets a click on another item through and forgets the hold", () => {
  noteHeld("series-1");

  const other = isReleaseOfHold("series-2");
  const held = isReleaseOfHold("series-1");

  expect(other).toBe(false);
  expect(held).toBe(false);
});

test("swallows the release of the second hold after the first was released", () => {
  noteHeld("series-1");
  isReleaseOfHold("series-1");
  pointerDown();
  noteHeld("series-2");

  expect(isReleaseOfHold("series-2")).toBe(true);
});

test("swallows only the release of the latest hold when two follow each other", () => {
  noteHeld("series-1");
  pointerDown();
  noteHeld("series-2");

  expect(isReleaseOfHold("series-1")).toBe(false);
});
