import { expect, test } from "vitest";

import { askToEditDetails, takeAskToEditDetails } from "./asked-to-edit.ts";

test("hands over a request to edit once", () => {
  askToEditDetails("one");

  expect(takeAskToEditDetails("one")).toBe(true);
  expect(takeAskToEditDetails("one")).toBe(false);
});

test("drops a request once another series is shown", () => {
  askToEditDetails("one");

  expect(takeAskToEditDetails("two")).toBe(false);
  expect(takeAskToEditDetails("one")).toBe(false);
});
