import { expect, test } from "vitest";

import { countThatFit } from "./leading-that-fit.ts";

test.each([
  { room: 220, fitting: 3 },
  { room: 219, fitting: 2 },
  { room: 145, fitting: 2 },
  { room: 70, fitting: 1 },
  { room: 69, fitting: 0 },
])("fits $fitting of three items in $room px", ({ room, fitting }) => {
  expect(countThatFit(room, [70, 70, 70], 5)).toBe(fitting);
});

test("leaves out a small item behind one without room", () => {
  expect(countThatFit(100, [60, 60, 10], 0)).toBe(1);
});

test("fits nothing of an empty row", () => {
  expect(countThatFit(100, [], 8)).toBe(0);
});
