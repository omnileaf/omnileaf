import { expect, test } from "vitest";

import { anchorOf, isStillShown, rowsShown, shiftDue } from "./row-shift";
import { RowHeights } from "./stack-window";

const ROW = 100;
const EXTRA_ROWS = 2;

function heightsWith(measured: readonly number[]): RowHeights {
  return new RowHeights(
    { count: 20, isHeading: [], strides: { row: ROW, heading: ROW } },
    new Map(measured.map((row) => [row, ROW] as const)),
  );
}

test("holds the first row on the screen whose height was known", () => {
  const placed = { heights: heightsWith([3, 7, 8]), shift: -50 };

  expect(anchorOf(placed, { top: 500, bottom: 900 })).toEqual({
    kind: "row",
    row: 7,
    at: 650,
    isKnown: true,
  });
});

test("holds the end of the list when it shows and none of the rows are known", () => {
  const placed = { heights: heightsWith([2]), shift: 30 };

  expect(anchorOf(placed, { top: 1700, bottom: 2100 })).toEqual({
    kind: "end",
    at: 2030,
  });
});

test("holds the end of a list above the screen", () => {
  const placed = { heights: heightsWith([19]), shift: 0 };

  expect(anchorOf(placed, { top: 2500, bottom: 2900 })).toEqual({
    kind: "end",
    at: 2000,
  });
});

test("holds the row at the top when nothing on the screen was known", () => {
  const placed = { heights: heightsWith([]), shift: 0 };

  expect(anchorOf(placed, { top: 450, bottom: 900 })).toEqual({
    kind: "row",
    row: 4,
    at: 400,
    isKnown: false,
  });
});

test.each([
  { shift: 0, top: 0, due: "none", why: "nothing was taken up" },
  { shift: -150, top: 900, due: "none", why: "rows far down fit" },
  { shift: 150, top: 900, due: "none", why: "the space is far above" },
  { shift: -150, top: 220, due: "at rest", why: "a row above no longer fits" },
  { shift: 150, top: 220, due: "at rest", why: "the space is just above" },
  { shift: -150, top: 40, due: "now", why: "the top row is cut off" },
  { shift: 150, top: 140, due: "now", why: "the space shows" },
  { shift: 150, top: -900, due: "unseen", why: "the list is below" },
] as const)("moves the rows back $due when $why", ({ shift, top, due }) => {
  const placed = { heights: heightsWith([]), shift };

  expect(shiftDue(placed, { top, bottom: top + 400 }, EXTRA_ROWS)).toBe(due);
});

test("tells rows still on the screen from ones jumped away from", () => {
  const placed = { heights: heightsWith([]), shift: 0 };
  const before = rowsShown(placed, { top: 500, bottom: 900 });
  const scrolled = rowsShown(placed, { top: 800, bottom: 1200 });
  const jumped = rowsShown(placed, { top: 900, bottom: 1300 });

  expect([scrolled, jumped].map((now) => isStillShown(before, now))).toEqual([
    true,
    false,
  ]);
});

test("counts the end of the list as something still on the screen", () => {
  const placed = { heights: heightsWith([]), shift: 0 };
  const past = rowsShown(placed, { top: 2100, bottom: 2500 });
  const atEnd = rowsShown(placed, { top: 1900, bottom: 2300 });

  expect(isStillShown(past, atEnd)).toBe(true);
});
