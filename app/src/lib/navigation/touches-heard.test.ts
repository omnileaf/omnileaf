import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { CLICK_WAIT_MS, TouchesHeard } from "./touches-heard";

const TOUCHED_AT = new Date("2026-12-28T12:00:00Z");
const BUSY_MS = 5_000;
const CLOCKS_APART_MS = 5;

beforeEach(() => {
  vi.useFakeTimers({ now: TOUCHED_AT });
});

afterEach(() => {
  vi.useRealTimers();
});

function listening(page = new EventTarget()) {
  return { page, touches: new TouchesHeard(page) };
}

/** Makes an event at the time the held clock shows, since a browser stamps it with the real one. */
function madeNow<Made extends Event>(event: Made): Made {
  Object.defineProperty(event, "timeStamp", { value: performance.now() });
  return event;
}

function click(): MouseEvent {
  return madeNow(new MouseEvent("click", { bubbles: true }));
}

function lifted(pointerType = "touch"): PointerEvent {
  return madeNow(new PointerEvent("pointerup", { pointerType }));
}

test("has not heard a touch the page was given nothing of", () => {
  const { touches } = listening();

  expect(touches.has(TOUCHED_AT.getTime())).toBe(false);
});

test("has heard a touch once it clicks, and none made after that", () => {
  const { page, touches } = listening();

  page.dispatchEvent(click());

  const later = TOUCHED_AT.getTime() + 1_000;
  expect([touches.has(TOUCHED_AT.getTime()), touches.has(later)]).toEqual([
    true,
    false,
  ]);
});

test("has heard a touch that Android times a few milliseconds later than the page", () => {
  const { page, touches } = listening();

  page.dispatchEvent(click());

  expect(touches.has(TOUCHED_AT.getTime() + CLOCKS_APART_MS)).toBe(true);
});

test("has heard a touch whose click a control keeps to itself", () => {
  const control = document.createElement("button");
  control.addEventListener("click", (event) => {
    event.stopPropagation();
  });
  const around = document.createElement("div");
  around.append(control);
  const { touches } = listening(around);

  control.dispatchEvent(click());

  expect(touches.has(TOUCHED_AT.getTime())).toBe(true);
});

test("waits for the click of a finger lifted, and no longer than one can take", () => {
  const { page, touches } = listening();
  const heard = () => touches.has(TOUCHED_AT.getTime());

  page.dispatchEvent(lifted());
  const atOnce = heard();
  vi.advanceTimersByTime(CLICK_WAIT_MS - 1);
  const justBefore = heard();
  vi.advanceTimersByTime(1);

  expect([atOnce, justBefore, heard()]).toEqual([false, false, true]);
});

test("still waits for the click right after the page was busy", () => {
  const { page, touches } = listening();
  page.dispatchEvent(lifted());

  vi.setSystemTime(TOUCHED_AT.getTime() + BUSY_MS);
  vi.advanceTimersToNextTimer();

  expect(touches.has(TOUCHED_AT.getTime())).toBe(false);
});

test("counts a touch from when it was made, however late a busy page takes it in", () => {
  const { page, touches } = listening();
  const tapped = click();

  vi.advanceTimersByTime(BUSY_MS);
  page.dispatchEvent(tapped);

  expect([
    touches.has(TOUCHED_AT.getTime()),
    touches.has(TOUCHED_AT.getTime() + BUSY_MS),
  ]).toEqual([true, false]);
});

test("still has heard a newer touch once the wait for an older one's click is over", () => {
  const { page, touches } = listening();
  page.dispatchEvent(lifted());
  vi.advanceTimersByTime(CLICK_WAIT_MS / 2);
  const newer = Date.now();
  page.dispatchEvent(click());

  vi.advanceTimersByTime(CLICK_WAIT_MS);

  expect(touches.has(newer)).toBe(true);
});

test("has heard a touch that Android took away", () => {
  const { page, touches } = listening();

  page.dispatchEvent(
    madeNow(new PointerEvent("pointercancel", { pointerType: "touch" })),
  );
  vi.advanceTimersByTime(CLICK_WAIT_MS);

  expect(touches.has(TOUCHED_AT.getTime())).toBe(true);
});

test("counts no mouse button let go as a touch", () => {
  const { page, touches } = listening();

  page.dispatchEvent(lifted("mouse"));
  vi.advanceTimersByTime(CLICK_WAIT_MS);

  expect(touches.has(TOUCHED_AT.getTime())).toBe(false);
});
