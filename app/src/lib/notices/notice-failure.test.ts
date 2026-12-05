import { afterEach, expect, test, vi } from "vitest";

import type { Notice } from "./notices.ts";
import {
  failureNotice,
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

test("says a name or text is too long in place of the action's failure", () => {
  const { notices, shown } = shownAndReported();

  noticeFailureOf(
    notices,
    { code: "nameTooLong", message: "that name is too long" },
    "Couldn’t save the details",
  );
  noticeFailureOf(
    notices,
    { code: "textTooLong", message: "that text is too long" },
    "Couldn’t save the details",
  );

  expect(shown.map(({ title }) => title)).toEqual([
    "That name is too long.",
    "That text is too long.",
  ]);
});
