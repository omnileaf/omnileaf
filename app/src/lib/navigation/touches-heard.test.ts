import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { CLICK_WAIT_MS, TouchesHeard } from "./touches-heard";

const TOUCHED_AT = new Date("2026-12-28T12:00:00Z");
const BUSY_MS = 5_000;

beforeEach(() => {
  vi.useFakeTimers({ now: TOUCHED_AT });
});

afterEach(() => {
  vi.useRealTimers();
});

function listening() {
  const page = new EventTarget();
  return { page, touches: new TouchesHeard(page) };
}

function lifted(pointerType = "touch"): PointerEvent {
  return new PointerEvent("pointerup", { pointerType });
}

test("has not heard a touch the page was given nothing of", () => {
  const { touches } = listening();

  expect(touches.has(TOUCHED_AT.getTime())).toBe(false);
});

test("has heard a touch once it clicks, and none made after that", () => {
  const { page, touches } = listening();

  page.dispatchEvent(new MouseEvent("click"));

  const later = TOUCHED_AT.getTime() + 1_000;
  expect([touches.has(TOUCHED_AT.getTime()), touches.has(later)]).toEqual([
    true,
    false,
  ]);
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

test("has heard a touch that Android took away", () => {
  const { page, touches } = listening();

  page.dispatchEvent(
    new PointerEvent("pointercancel", { pointerType: "touch" }),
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
