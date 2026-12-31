import { expect, test } from "vitest";

import {
  askedPastLimits,
  askedPull,
  shownPastLimits,
  shownPull,
} from "./zoom-limits.ts";

const RANGE = { least: 1, most: 5 };

test.each([1, 1.7, 5])("shows a page at %f as it was asked for", (asked) => {
  expect(shownPastLimits(asked, RANGE)).toBe(asked);
});

test("gives way less and less past the limits", () => {
  const smaller = [0.8, 0.4, 0.2].map((asked) => shownPastLimits(asked, RANGE));
  const larger = [6, 10, 20].map((asked) => shownPastLimits(asked, RANGE));

  expect(smaller[0]).toBeLessThan(1);
  expect(smaller[2]).toBeGreaterThan(0.5);
  expect(smaller).toEqual([...smaller].sort((one, other) => other - one));
  expect(larger[0]).toBeGreaterThan(5);
  expect(larger[2]).toBeLessThan(10);
  expect(larger).toEqual([...larger].sort((one, other) => one - other));
});

test.each([0.6, 1, 3, 5, 6.5])("goes on from a page caught at %f", (shown) => {
  expect(shownPastLimits(askedPastLimits(shown, RANGE), RANGE)).toBeCloseTo(
    shown,
  );
});

test.each([-240, 0, 90])("goes on from a pull of %i px", (pull) => {
  expect(askedPull(shownPull(pull, 390), 390)).toBeCloseTo(pull);
});

test("follows a pull past an edge only part of the way", () => {
  expect(shownPull(-160, 390)).toBeGreaterThan(-160);
  expect(shownPull(-160, 390)).toBeLessThan(-40);
  expect(shownPull(100_000, 390)).toBeLessThan(160);
});
