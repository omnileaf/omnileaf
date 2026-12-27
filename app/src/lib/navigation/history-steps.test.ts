import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { HistorySteps, STEP_SILENCE_MS } from "./history-steps";

const PERSONS = { isPersonsBack: true } as const;
const NEXT_TASK_MS = 1;
const APPS = { isPersonsBack: false } as const;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function stepsFrom(level: number) {
  const at = { level };
  const steps = new HistorySteps(
    () => at.level,
    (ms, run) => {
      const timer = setTimeout(run, ms);
      return () => {
        clearTimeout(timer);
      };
    },
  );
  const landAt = (landed: number) => {
    at.level = landed;
    return steps.arrive();
  };
  return { steps, landAt };
}

test("has a step under way from when it is asked for until it arrives", () => {
  const { steps, landAt } = stepsFrom(2);

  steps.ask(-1, PERSONS);
  const whileUnderWay = steps.isUnderWay;
  landAt(1);

  expect(whileUnderWay).toBe(true);
  expect(steps.isUnderWay).toBe(false);
});

test.each([
  [0, false],
  [1, true],
])("tells from level %i whether a step back lands on a page", (level, can) => {
  expect(stepsFrom(level).steps.canStepBack(0)).toBe(can);
});

test("counts the steps still under way before it takes another back", () => {
  const { steps } = stepsFrom(2);

  steps.ask(-1, PERSONS);
  const afterOne = steps.canStepBack(0);
  steps.ask(-1, PERSONS);

  expect([afterOne, steps.canStepBack(0)]).toEqual([true, false]);
});

test("takes the steps a browser made into one for arrived together", () => {
  const { steps, landAt } = stepsFrom(3);
  steps.ask(-1, APPS);
  steps.ask(-1, PERSONS);

  expect(landAt(1)).toBe(1);
  expect(steps.isUnderWay).toBe(false);
});

test("waits for the second of two steps that arrive apart", () => {
  const { steps, landAt } = stepsFrom(3);
  steps.ask(-1, APPS);
  steps.ask(-1, PERSONS);

  expect(landAt(2)).toBeUndefined();
  expect(steps.isUnderWay).toBe(true);
  expect(landAt(1)).toBe(1);
  expect(steps.isUnderWay).toBe(false);
});

test("takes a step nobody asked the page for as the newest Back", () => {
  const { steps, landAt } = stepsFrom(2);
  steps.ask(-1, PERSONS);
  landAt(1);

  expect(landAt(0)).toBe(Infinity);
});

test("counts only the person's own Backs", () => {
  const { steps } = stepsFrom(3);

  steps.ask(-1, PERSONS);
  steps.ask(-1, APPS);

  expect(steps.backs).toBe(1);
});

test("counts the entries to come, less the Backs that wait for them", () => {
  const { steps } = stepsFrom(1);
  steps.ask(-1, APPS);

  expect([1, 0].map((toCome) => steps.canStepBack(toCome))).toEqual([
    true,
    false,
  ]);
  expect(stepsFrom(1).steps.canStepBack(-1)).toBe(false);
});

test("knows a Back asked for later by when it was pressed", () => {
  const { steps, landAt } = stepsFrom(2);
  const waited = steps.countWaitingBack();
  const backsBeforeTheTap = steps.backs;

  steps.ask(-1, { ...PERSONS, waited });

  expect(landAt(1)).toBe(1);
  expect([backsBeforeTheTap, steps.backs]).toEqual([1, 1]);
});

test("awaits a Back that waits to be asked for, though no step is under way for it", () => {
  const { steps } = stepsFrom(2);

  steps.countWaitingBack();

  expect([steps.isAwaited, steps.isUnderWay]).toEqual([true, false]);
});

test("tells of the last arrival only once a Back that waited for it has arrived too", () => {
  const { steps, landAt } = stepsFrom(3);
  const run = vi.fn();
  steps.ask(-1, APPS);
  const waited = steps.countWaitingBack();
  steps.onceArrived(run);

  landAt(2);
  vi.advanceTimersByTime(NEXT_TASK_MS);
  const beforeItWasAsked = run.mock.calls.length;
  steps.ask(-1, { ...PERSONS, waited });
  landAt(1);
  vi.advanceTimersByTime(NEXT_TASK_MS);

  expect(beforeItWasAsked).toBe(0);
  expect(run).toHaveBeenCalledOnce();
  expect(steps.isAwaited).toBe(false);
});

test("gives a Back that waits its full time from when the last step before it ended", () => {
  const { steps, landAt } = stepsFrom(3);
  steps.countWaitingBack();
  steps.ask(-1, APPS);
  vi.advanceTimersByTime(STEP_SILENCE_MS - NEXT_TASK_MS);
  landAt(2);

  vi.advanceTimersByTime(STEP_SILENCE_MS - NEXT_TASK_MS);
  const justBefore = steps.isAwaited;
  vi.advanceTimersByTime(NEXT_TASK_MS);

  expect([justBefore, steps.isAwaited]).toEqual([true, false]);
});

test("gives up one Back that waits only once, however often it is asked for", () => {
  const { steps, landAt } = stepsFrom(3);
  const first = steps.countWaitingBack();
  steps.countWaitingBack();

  steps.ask(-1, { ...PERSONS, waited: first });
  steps.ask(-1, { ...PERSONS, waited: first });
  landAt(1);

  expect([steps.isUnderWay, steps.isAwaited]).toEqual([false, true]);
});

test.each([
  { step: "a reload", delta: 0 },
  { step: "a step out of the app", delta: -2 },
])("waits for nothing after $step", ({ delta }) => {
  const { steps } = stepsFrom(1);

  steps.ask(delta, PERSONS);

  expect(steps.isUnderWay).toBe(false);
});

test("tells of the last arrival only once everyone has heard of it", () => {
  const { steps, landAt } = stepsFrom(2);
  const run = vi.fn();
  steps.ask(-1, PERSONS);
  steps.onceArrived(run);

  landAt(1);
  const atOnce = run.mock.calls.length;
  vi.advanceTimersByTime(NEXT_TASK_MS);

  expect(atOnce).toBe(0);
  expect(run).toHaveBeenCalledOnce();
});

test("goes on waiting when another step is asked for just after one arrived", () => {
  const { steps, landAt } = stepsFrom(2);
  const run = vi.fn();
  steps.ask(-1, PERSONS);
  steps.onceArrived(run);

  landAt(1);
  steps.ask(-1, PERSONS);
  vi.advanceTimersByTime(NEXT_TASK_MS);
  const betweenTheTwo = run.mock.calls.length;
  landAt(0);
  vi.advanceTimersByTime(NEXT_TASK_MS);

  expect(betweenTheTwo).toBe(0);
  expect(run).toHaveBeenCalledOnce();
});

test("gives a step up that never arrives", () => {
  const { steps } = stepsFrom(2);
  const run = vi.fn();
  steps.ask(1, APPS);
  steps.onceArrived(run);

  vi.advanceTimersByTime(STEP_SILENCE_MS);
  vi.advanceTimersByTime(NEXT_TASK_MS);

  expect(steps.isUnderWay).toBe(false);
  expect(run).toHaveBeenCalledOnce();
});
