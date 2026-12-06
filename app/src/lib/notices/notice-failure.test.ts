import { afterEach, expect, test, vi } from "vitest";

import type { Notice } from "./notices.ts";
import {
  failureNotice,
  failureTitleOf,
  noticeFailure,
  noticeFailureOf,
  noticeIfFailed,
} from "./notice-failure.ts";

const CORE_FAILURE = { code: "internal", message: "the catalog is read-only" };

afterEach(() => {
  vi.unstubAllGlobals();
});

function shownAndReported() {
  const shown: Notice[] = [];
  const reported: unknown[] = [];
  vi.stubGlobal("reportError", (error: unknown) => reported.push(error));
  return { notices: { show: (n: Notice) => shown.push(n) }, shown, reported };
}

test("draws every failure as a warning with the same look", () => {
  expect(failureNotice("Couldn't do it. Try again.")).toMatchObject({
    tone: "warning",
    title: "Couldn't do it. Try again.",
  });
  expect(failureNotice("A")).toHaveProperty("icon");
});

test("shows the notice and gives it back to withdraw later", () => {
  const { notices, shown, reported } = shownAndReported();

  const notice = noticeFailure(notices, "Couldn't do it.");

  expect(shown).toEqual([notice]);
  expect(reported).toEqual([]);
});

test("shows the notice for a failure the core answered with", () => {
  const { notices, shown, reported } = shownAndReported();

  noticeFailureOf(notices, CORE_FAILURE, "Couldn't do it.");

  expect(shown.map((notice) => notice.title)).toEqual(["Couldn't do it."]);
  expect(reported).toEqual([]);
});

test.each([
  ["a thrown string", "invalid args `folder` for command"],
  ["an error", new Error("no such command")],
  ["nothing", undefined],
])("reports %s instead, since the core never saw it", (_name, failure) => {
  const { notices, shown, reported } = shownAndReported();

  const notice = noticeFailureOf(notices, failure, "Couldn't do it.");

  expect(notice).toBeUndefined();
  expect(shown).toEqual([]);
  expect(reported).toEqual([failure]);
});

test("says nothing when the call went through", () => {
  const { notices, shown, reported } = shownAndReported();

  expect(
    noticeIfFailed(notices, { status: "ok" }, "Couldn't."),
  ).toBeUndefined();
  expect([shown, reported]).toEqual([[], []]);
});

test("shows the notice when the call came back as a core failure", () => {
  const { notices, shown } = shownAndReported();

  noticeIfFailed(
    notices,
    { status: "error", error: CORE_FAILURE },
    "Couldn't.",
  );

  expect(shown).toHaveLength(1);
});

test("gives the title to say for a failure the core answered with", () => {
  const { reported } = shownAndReported();

  expect(failureTitleOf(CORE_FAILURE, "Couldn't do it.")).toBe(
    "Couldn't do it.",
  );
  expect(reported).toEqual([]);
});

test("reports a failure the core never saw and gives no title to say", () => {
  const { reported } = shownAndReported();
  const failure = new Error("no such command");

  expect(failureTitleOf(failure, "Couldn't do it.")).toBeUndefined();
  expect(reported).toEqual([failure]);
});
