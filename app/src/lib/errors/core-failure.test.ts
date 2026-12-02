import { expect, test } from "vitest";

import { isCoreFailure } from "./core-failure.ts";

test("knows a failure the core sent by its code and message alone", () => {
  expect(isCoreFailure({ code: "internal", message: "broken" })).toBe(true);
});

test.each([
  ["an error", new Error("broken")],
  ["a string", "broken"],
  ["nothing", undefined],
  ["null", null],
  ["an object with other fields", { code: "internal", message: "x", more: 1 }],
  ["a code that is not a string", { code: 5, message: "broken" }],
])("does not take %s for one", (_name, value) => {
  expect(isCoreFailure(value)).toBe(false);
});
