import { expect, test } from "vitest";

import { isForField } from "./field-keys";

const LINK = document.createElement("a");
const BUTTON = document.createElement("button");

test.each(["a", "7", "é", "Backspace", "Delete", "Dead", "Process"])(
  "gives %s pressed on a result to the field",
  (key) => {
    expect(isForField({ key, target: LINK })).toBe(true);
    expect(isForField({ key, target: BUTTON })).toBe(true);
  },
);

test("gives a space to the field from a link, which a space does nothing to, but not from a button it presses", () => {
  expect(isForField({ key: " ", target: LINK })).toBe(true);
  expect(isForField({ key: " ", target: BUTTON })).toBe(false);
});

test.each(["Tab", "Shift", "Meta", "ArrowDown", "Enter", "Escape", "F5"])(
  "leaves %s with the result",
  (key) => {
    expect(isForField({ key, target: LINK })).toBe(false);
  },
);
