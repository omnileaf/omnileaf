import { expect, test } from "vitest";

import { narrowedLine } from "./narrowed-line";

test("says which filter narrows the results and the words they match", () => {
  expect(narrowedLine(["unread"], "harbour")).toBe(
    "Unread only, matching “harbour”.",
  );
});

test("names only the filter when no words are typed", () => {
  expect(narrowedLine(["finished"], "")).toBe("Finished only.");
});

test("names every typed filter in the order typed", () => {
  expect(narrowedLine(["started", "unread"], "harbour")).toBe(
    "Started only, Unread only, matching “harbour”.",
  );
});

test("says nothing while no filter is typed", () => {
  expect(narrowedLine([], "harbour")).toBeUndefined();
});
