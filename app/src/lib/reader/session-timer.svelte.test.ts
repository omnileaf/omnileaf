import { afterEach, expect, test, vi } from "vitest";

import { SessionTimer } from "./session-timer.svelte.ts";

const SECOND = 1000;
const FIVE_MINUTES = 300 * SECOND;
const NOW = new Date("2026-01-01T00:00:00Z");

function setUp(): { timer: SessionTimer; finished: ReturnType<typeof vi.fn> } {
  vi.useFakeTimers({
    toFake: ["Date", "performance", "setTimeout", "clearTimeout"],
  });
  vi.setSystemTime(NOW);
  const finished = vi.fn();
  return {
    timer: new SessionTimer(
      { monotonic: () => performance.now(), wall: Date.now },
      finished,
    ),
    finished,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

test("pauses and resumes with the exact fractional second preserved", () => {
  const { timer, finished } = setUp();
  timer.choose("5");
  timer.toggle();
  vi.advanceTimersByTime(1250);
  timer.toggle();

  expect(timer.phase).toBe("paused");
  expect(timer.secondsLeft).toBe(299);
  vi.advanceTimersByTime(FIVE_MINUTES);
  expect(timer.secondsLeft).toBe(299);
  expect(finished).not.toHaveBeenCalled();

  timer.toggle();
  vi.advanceTimersByTime(749);
  expect(timer.secondsLeft).toBe(299);
  vi.advanceTimersByTime(1);
  expect(timer.secondsLeft).toBe(298);
});

test("catches up to the deadline on return and expires once", () => {
  const { timer, finished } = setUp();
  timer.choose("5");
  timer.toggle();
  timer.suspend();

  vi.setSystemTime(NOW.getTime() + FIVE_MINUTES + SECOND);
  expect(finished).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  timer.resume();
  timer.resume();

  expect(timer.phase).toBe("finished");
  expect(timer.secondsLeft).toBe(0);
  expect(finished).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

test("locks the duration while running and clears the deadline on reset", () => {
  const { timer, finished } = setUp();
  expect(timer.secondsLeft).toBe(900);
  timer.choose("5");
  timer.toggle();

  timer.choose("60");
  expect(timer.duration).toBe("5");
  timer.reset();
  vi.advanceTimersByTime(FIVE_MINUTES);

  expect(timer.phase).toBe("ready");
  expect(timer.secondsLeft).toBe(300);
  expect(finished).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

test("expires at the deadline and starts a fresh countdown after expiry", () => {
  const { timer, finished } = setUp();
  timer.choose("5");
  timer.toggle();

  vi.advanceTimersByTime(FIVE_MINUTES - 1);
  expect(timer.secondsLeft).toBe(1);
  expect(finished).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);

  expect(timer.secondsLeft).toBe(0);
  expect(timer.phase).toBe("finished");
  expect(finished).toHaveBeenCalledTimes(1);
  timer.toggle();
  expect(timer.phase).toBe("running");
  expect(timer.secondsLeft).toBe(300);
  timer.reset();
});

test.each([-FIVE_MINUTES, FIVE_MINUTES])(
  "ignores a foreground wall-clock correction of %d ms",
  (correction) => {
    const { timer, finished } = setUp();
    timer.choose("5");
    timer.toggle();

    vi.setSystemTime(NOW.getTime() + correction);
    vi.advanceTimersByTime(SECOND);

    expect(timer.secondsLeft).toBe(299);
    expect(finished).not.toHaveBeenCalled();
  },
);

test("does not count suspended time twice when the monotonic clock keeps running", () => {
  const { timer } = setUp();
  timer.choose("5");
  timer.toggle();
  timer.suspend();

  vi.advanceTimersByTime(20 * SECOND);
  timer.resume();

  expect(timer.secondsLeft).toBe(280);
});
