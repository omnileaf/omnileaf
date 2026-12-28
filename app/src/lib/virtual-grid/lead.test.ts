import { expect, test } from "vitest";

import { isOutOfReach, LEAD_AT_REST, leadFor } from "./lead";

const SCREEN = 800;
const ROW = 200;
const NEAREST = { above: 2, below: 2 };

function moved(by: number, drawnPast = NEAREST) {
  return leadFor({
    from: { top: 5000, bottom: 5000 + SCREEN },
    to: { top: 5000 + by, bottom: 5000 + by + SCREEN },
    drawnPast,
    rowSize: ROW,
  });
}

test("draws as many rows either side of a page that stays put", () => {
  expect(moved(0)).toEqual(LEAD_AT_REST);
});

test.each([
  { by: 40, lead: { above: 2, below: 2 } },
  { by: 300, lead: { above: 2, below: 3 } },
  { by: -300, lead: { above: 3, below: 2 } },
])("draws the way of two more moves of $by px ahead", ({ by, lead }) => {
  expect(moved(by)).toEqual(lead);
});

test("draws a screen ahead at most", () => {
  expect(moved(700)).toEqual({ above: 2, below: 4 });
});

test("keeps the rows drawn ahead as the page slows down", () => {
  expect(moved(40, { above: 2, below: 4 })).toEqual({ above: 2, below: 4 });
});

test("draws nothing further ahead of a jump", () => {
  expect(moved(20_000)).toEqual(LEAD_AT_REST);
});

test.each([
  { where: "more than a screen above it", top: -1601, isOut: true },
  { where: "a screen above it", top: -1600, isOut: false },
  { where: "a screen below it", top: 3800, isOut: false },
  { where: "more than a screen below it", top: 3801, isOut: true },
])(
  "tells whether a list of 3000 px is out of reach from $where",
  ({ top, isOut }) => {
    expect(isOutOfReach({ top, bottom: top + SCREEN }, 3000)).toBe(isOut);
  },
);
