import { expect, test } from "vitest";

import {
  medianOf,
  RowHeights,
  type RowLayout,
  stackWindow,
} from "./stack-window";

const ROW = 72;
const HEADING = 44;
const NO_EXTRA_ROWS = 0;

function runsOf(...lengths: readonly number[]): readonly boolean[] {
  return lengths.flatMap((length) => [
    true,
    ...Array.from({ length }, () => false),
  ]);
}

function layoutOf(
  isHeading: readonly boolean[],
  count = isHeading.length,
): RowLayout {
  return { count, isHeading, strides: { row: ROW, heading: HEADING } };
}

function heightsOf(
  isHeading: readonly boolean[],
  count = isHeading.length,
): RowHeights {
  return new RowHeights(layoutOf(isHeading, count));
}

test("places each row after the rows and shorter headings above it", () => {
  const heights = heightsOf(runsOf(2, 1));

  expect([0, 1, 2, 3, 4, 5].map((index) => heights.offsetOf(index))).toEqual([
    0,
    HEADING,
    HEADING + ROW,
    HEADING + 2 * ROW,
    2 * HEADING + 2 * ROW,
    2 * HEADING + 3 * ROW,
  ]);
});

test("makes room for every row and heading at its own height", () => {
  const window = stackWindow(
    heightsOf(runsOf(12, 12)),
    { top: 0, bottom: 100 },
    NO_EXTRA_ROWS,
  );

  expect(window.size).toBe(2 * HEADING + 24 * ROW);
});

test("starts at the row the screen's top falls in, past shorter headings", () => {
  const heights = heightsOf(runsOf(12, 12));
  const secondRunsFirstRow = 14;
  const top = heights.offsetOf(secondRunsFirstRow) + ROW / 2;

  const window = stackWindow(
    heights,
    { top, bottom: top + 3 * ROW },
    NO_EXTRA_ROWS,
  );

  expect(window.start).toBe(secondRunsFirstRow);
  expect(window.before).toBe(heights.offsetOf(secondRunsFirstRow));
  expect(window.end).toBe(secondRunsFirstRow + 4);
});

test("keeps extra rows on either side of the screen", () => {
  const heights = heightsOf(runsOf(12, 12));
  const top = heights.offsetOf(14);

  const window = stackWindow(heights, { top, bottom: top + ROW }, 2);

  expect([window.start, window.end]).toEqual([12, 17]);
});

test("lays out no rows while the list is far below the screen", () => {
  const window = stackWindow(
    heightsOf(runsOf(12)),
    { top: -900, bottom: -100 },
    NO_EXTRA_ROWS,
  );

  expect([window.start, window.end, window.before]).toEqual([0, 0, 0]);
});

test("lays out no rows once the list is far above the screen", () => {
  const heights = heightsOf(runsOf(12));

  const window = stackWindow(
    heights,
    { top: 5000, bottom: 5800 },
    NO_EXTRA_ROWS,
  );

  expect([window.start, window.end]).toEqual([13, 13]);
  expect(window.before).toBe(window.size);
});

test("lays out nothing for an empty list", () => {
  const window = stackWindow(
    heightsOf([]),
    { top: 0, bottom: 800 },
    NO_EXTRA_ROWS,
  );

  expect(window).toEqual({ start: 0, end: 0, before: 0, size: 0 });
});

test("counts rows yet to come as rows", () => {
  const heights = heightsOf(runsOf(2), 5);

  const window = stackWindow(heights, { top: 0, bottom: 100 }, NO_EXTRA_ROWS);

  expect(window.size).toBe(HEADING + 4 * ROW);
});

test("places measured rows and headings at their own heights", () => {
  const heights = new RowHeights(
    layoutOf(runsOf(3)),
    new Map([
      [0, 50],
      [1, 56],
      [2, 88],
      [3, 56],
    ]),
  );

  expect([0, 1, 2, 3, 4].map((index) => heights.offsetOf(index))).toEqual([
    0, 50, 106, 194, 250,
  ]);
});

test("makes room for every row at its measured height", () => {
  const heights = new RowHeights(
    layoutOf(runsOf(2)),
    new Map([
      [1, 120],
      [2, 40],
    ]),
  );

  const window = stackWindow(heights, { top: 0, bottom: 100 }, NO_EXTRA_ROWS);

  expect(window.size).toBe(HEADING + 160);
});

test("starts at the row the screen's top falls in among rows of different heights", () => {
  const heights = new RowHeights(
    layoutOf(runsOf(4)),
    new Map([
      [1, 56],
      [2, 200],
      [3, 56],
      [4, 200],
    ]),
  );
  const top = heights.offsetOf(3) + 10;

  const window = stackWindow(
    heights,
    { top, bottom: top + 100 },
    NO_EXTRA_ROWS,
  );

  expect([window.start, window.end]).toEqual([3, 5]);
  expect(window.before).toBe(HEADING + 256);
});

test("expects rows not yet drawn to be as tall as before, however others turn out", () => {
  const heights = new RowHeights(
    layoutOf(runsOf(5)),
    new Map([
      [1, 200],
      [2, 40],
    ]),
  );

  heights.measure(3, 60);

  expect(heights.offsetOf(6) - heights.offsetOf(4)).toBe(2 * ROW);
  expect(heights.offsetOf(4)).toBe(HEADING + 300);
});

test("moves only the rows below one that is measured again", () => {
  const heights = heightsOf(runsOf(7));
  const before = Array.from({ length: 9 }, (_, row) => heights.offsetOf(row));

  heights.measure(4, 100);
  heights.measure(4, 90);

  expect(before.map((offset, row) => heights.offsetOf(row) - offset)).toEqual([
    0, 0, 0, 0, 0, 18, 18, 18, 18,
  ]);
  expect(heights.heightOf(4)).toBe(90);
});

test("expects the last row to have no gap under it where that is left out", () => {
  const heights = new RowHeights({
    ...layoutOf(runsOf(3)),
    gapLeftOut: 12,
  });
  const whole = heights.offsetOf(4);

  heights.measure(3, ROW - 12);

  expect(whole).toBe(HEADING + 3 * ROW - 12);
  expect(heights.offsetOf(4)).toBe(whole);
});

test("tells which rows it has measured", () => {
  const heights = heightsOf(runsOf(3));

  heights.measure(2, ROW);

  expect([1, 2].map((row) => heights.isMeasured(row))).toEqual([false, true]);
});

test("refuses to measure a row past the end of the list", () => {
  const heights = heightsOf(runsOf(2));

  expect(() => {
    heights.measure(3, ROW);
  }).toThrow(RangeError);
});

test.each([
  { values: [200, 40, 60], median: 60 },
  { values: [60, 200, 10, 40], median: 50 },
  { values: [], median: undefined },
])("finds the median of $values", ({ values, median }) => {
  expect(medianOf(values)).toBe(median);
});

test("draws every row the shift above it moves", () => {
  const heights = heightsOf(runsOf(12, 12));
  const top = heights.offsetOf(14);

  const window = stackWindow(heights, { top, bottom: top + ROW }, 1, {
    shift: -ROW,
  });

  expect([window.start, window.end]).toEqual([14, 17]);
  expect(window.before).toBe(heights.offsetOf(14) - ROW);
  expect(window.size).toBe(heights.offsetOf(26) - ROW);
});

test("leaves out rows a shift would put above the start of the list", () => {
  const heights = heightsOf(runsOf(12));

  const window = stackWindow(heights, { top: ROW, bottom: 2 * ROW }, 3, {
    shift: -(HEADING + ROW / 2),
  });

  expect(window.start).toBe(2);
  expect(window.before).toBe(ROW / 2);
});

test.each([
  { where: "above", seen: { top: 900, bottom: 1200 }, start: 5 },
  { where: "below", seen: { top: -900, bottom: -300 }, start: 0 },
])("draws none of a list far $where the screen", ({ seen, start }) => {
  const window = stackWindow(
    heightsOf([false, false, false, false, false]),
    seen,
    2,
  );

  expect([window.start, window.end]).toEqual([start, start]);
});

test.each([
  { where: "above", seen: { top: 900, bottom: 1200 }, start: 3, end: 5 },
  { where: "below", seen: { top: -900, bottom: -300 }, start: 0, end: 2 },
])(
  "draws the nearest rows of a list far $where the screen that always shows some",
  ({ seen, start, end }) => {
    const window = stackWindow(
      heightsOf([false, false, false, false, false]),
      seen,
      2,
      { keepsNearest: true },
    );

    expect([window.start, window.end]).toEqual([start, end]);
  },
);

test.each([
  { where: "above", seen: { top: 900, bottom: 1200 }, start: 3, end: 5 },
  { where: "below", seen: { top: -900, bottom: -300 }, start: 0, end: 2 },
])(
  "draws no more than the nearest rows of a list far $where the screen, however far ahead it draws",
  ({ seen, start, end }) => {
    const window = stackWindow(
      heightsOf([false, false, false, false, false]),
      seen,
      { above: 4, below: 4 },
      { keepsNearest: true },
    );

    expect([window.start, window.end]).toEqual([start, end]);
  },
);

test("estimates headings not yet drawn from the heading stride alone", () => {
  const heights = new RowHeights(
    layoutOf(runsOf(1, 1)),
    new Map([
      [0, 30],
      [1, 90],
    ]),
  );

  expect(heights.offsetOf(3) - heights.offsetOf(2)).toBe(HEADING);
  expect(heights.offsetOf(4) - heights.offsetOf(3)).toBe(ROW);
});

test("keeps the heights measured before the list grew by a page", () => {
  const measuredBeforeGrowing = new Map([
    [1, 120],
    [2, 40],
    [3, 120],
  ]);

  const heights = new RowHeights(layoutOf(runsOf(3, 3)), measuredBeforeGrowing);

  expect(
    [1, 2, 3, 4, 5].map(
      (index) => heights.offsetOf(index + 1) - heights.offsetOf(index),
    ),
  ).toEqual([120, 40, 120, HEADING, ROW]);
});

test("builds heights without measurements of rows outside the list", () => {
  const heights = new RowHeights(
    layoutOf(runsOf(2)),
    new Map([
      [-1, 500],
      [3, 500],
    ]),
  );

  expect(heights.offsetOf(3)).toBe(HEADING + 2 * ROW);
});

test("refuses to place a row past the end of the list", () => {
  const heights = heightsOf(runsOf(2));

  expect(() => heights.offsetOf(4)).toThrow(RangeError);
});

test("finds the row an offset falls in among rows of different heights", () => {
  const heights = new RowHeights(
    layoutOf(runsOf(3)),
    new Map([
      [1, 56],
      [2, 88],
    ]),
  );

  expect(
    [0, HEADING - 1, HEADING, HEADING + 56, HEADING + 143].map((offset) =>
      heights.rowAt(offset),
    ),
  ).toEqual([0, 0, 1, 2, 2]);
});

test("finds the first row for an offset above the list", () => {
  const heights = heightsOf(runsOf(2));

  expect(heights.rowAt(-100)).toBe(0);
});

test("finds the end of the list for an offset below its last row", () => {
  const heights = heightsOf(runsOf(2));

  expect(heights.rowAt(heights.offsetOf(3))).toBe(3);
});
