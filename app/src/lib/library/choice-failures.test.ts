import { afterEach, expect, test, vi } from "vitest";

import type { IpcError } from "#lib/ipc/bindings.ts";
import type { Notice } from "#lib/notices/notices.ts";

import { choiceFailures, choiceNotKept } from "./choice-failures.ts";

const CORE_FAILURE: IpcError = {
  code: "internal",
  message: "the catalog is read-only",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

function shown(): {
  notices: { show: (notice: Notice) => void };
  titles: string[];
} {
  const titles: string[] = [];
  return { notices: { show: (notice) => titles.push(notice.title) }, titles };
}

test("says a choice wasn't kept in one notice", () => {
  const { notices, titles } = shown();

  choiceNotKept(notices, CORE_FAILURE);

  expect(titles).toEqual(["Couldn’t keep that choice. Try again."]);
});

test("reports a choice the core never saw instead of saying it wasn't kept", () => {
  const { notices, titles } = shown();
  const reported: unknown[] = [];
  vi.stubGlobal("reportError", (error: unknown) => reported.push(error));
  const rejected = "invalid args `choice` for command `set_library_view`";

  choiceNotKept(notices, rejected);

  expect([titles, reported]).toEqual([[], [rejected]]);
});

test("reports a choice that couldn't be read and says nothing else", () => {
  const { notices, titles } = shown();
  const reported: unknown[] = [];
  vi.stubGlobal("reportError", (error: unknown) => reported.push(error));

  choiceFailures(notices).readFailed(CORE_FAILURE);

  expect([titles, reported]).toEqual([[], [CORE_FAILURE]]);
});

test("says a choice that couldn't be stored wasn't kept", () => {
  const { notices, titles } = shown();

  choiceFailures(notices).notKept(CORE_FAILURE);

  expect(titles).toEqual(["Couldn’t keep that choice. Try again."]);
});

test("lets the warning that a choice wasn't kept lapse, as the choice can be made again", () => {
  const shownNotices: Notice[] = [];

  choiceNotKept({ show: (notice) => shownNotices.push(notice) }, CORE_FAILURE);

  expect(shownNotices).toEqual([expect.objectContaining({ mayLapse: true })]);
});
