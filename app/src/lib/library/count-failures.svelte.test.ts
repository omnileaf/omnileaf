import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { IpcError } from "#lib/ipc/bindings.ts";

import {
  CountFailures,
  LIST_WAIT_MS,
  type ListOutcome,
} from "./count-failures.svelte";

const FAILURE: IpcError = {
  code: "internal",
  message: "the count couldn't be read",
};

function listAt(outcome: ListOutcome): () => ListOutcome {
  return () => outcome;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("reports a count failure once its list has loaded", () => {
  const report = vi.fn();
  const failures = new CountFailures(report);

  failures.hold(FAILURE, listAt("loaded"));
  failures.settle();

  expect(report).toHaveBeenCalledExactlyOnceWith(FAILURE);
});

test("drops a count failure whose own list failed, since its page says so", () => {
  const report = vi.fn();
  const failures = new CountFailures(report);

  failures.hold(FAILURE, listAt("failed"));
  failures.settle();
  vi.advanceTimersByTime(LIST_WAIT_MS);

  expect(report).not.toHaveBeenCalled();
});

test("waits while its list loads, then reports it when the list answers", () => {
  const report = vi.fn();
  const failures = new CountFailures(report);
  let outcome: ListOutcome = "loading";

  failures.hold(FAILURE, () => outcome);
  failures.settle();
  expect(report).not.toHaveBeenCalled();
  outcome = "loaded";
  failures.settle();

  expect(report).toHaveBeenCalledExactlyOnceWith(FAILURE);
});

test("reports a count failure whose list never answers once the wait is over", () => {
  const report = vi.fn();
  const failures = new CountFailures(report);

  failures.hold(FAILURE, listAt("loading"));
  failures.settle();
  vi.advanceTimersByTime(LIST_WAIT_MS - 1);
  expect(report).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);

  expect(report).toHaveBeenCalledExactlyOnceWith(FAILURE);
});

test("judges each count failure against its own list, not the one shown now", () => {
  const report = vi.fn();
  const failures = new CountFailures(report);
  const loadedTab: IpcError = { ...FAILURE, message: "a loaded tab's count" };
  const failedTab: IpcError = { ...FAILURE, message: "a failed tab's count" };

  failures.hold(loadedTab, listAt("loaded"));
  failures.hold(failedTab, listAt("failed"));
  failures.settle();

  expect(report.mock.calls).toEqual([[loadedTab]]);
});

test("reports nothing once stopped", () => {
  const report = vi.fn();
  const failures = new CountFailures(report);

  failures.hold(FAILURE, listAt("loading"));
  failures.stop();
  vi.advanceTimersByTime(LIST_WAIT_MS);

  expect(report).not.toHaveBeenCalled();
});
