import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { GIVE_BACK_SETTLES_MS } from "#lib/navigation/overlay-back.ts";

import { eventClockNow } from "#lib/page/presses.svelte.ts";
import { StepBack } from "./step-back.ts";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

test("goes back once and takes no press until the step before is shown", () => {
  const goBack = vi.fn();
  const back = new StepBack(goBack);

  back.begin();
  back.begin();
  const during = back.takesPressBegunAt(eventClockNow());
  back.end();

  expect(goBack).toHaveBeenCalledTimes(1);
  expect(during).toBe(false);
  expect(back.takesPressBegunAt(eventClockNow())).toBe(true);
});

test("refuses a press that began before the step was shown and ended after", () => {
  const back = new StepBack(() => undefined);
  back.begin();
  const landedAt = eventClockNow() - 1;

  back.end();

  expect(back.takesPressBegunAt(landedAt)).toBe(false);
});

test("takes presses again when history never moves", () => {
  const back = new StepBack(() => undefined);
  back.begin();

  vi.advanceTimersByTime(GIVE_BACK_SETTLES_MS);

  expect(back.takesPressBegunAt(eventClockNow())).toBe(true);
});
