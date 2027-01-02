import { expect, test } from "vitest";

import {
  type GridShape,
  outsideOf,
  rowWindow,
  withKeptRow,
  withThoseBeside,
} from "./row-window";

const ROW_STRIDE = 100;
const TEN_ROWS_OF_THREE: GridShape = {
  count: 30,
  columns: 3,
  rowStride: ROW_STRIDE,
};
const NO_EXTRA_ROWS = 0;

test("starts at the first item while the grid's top is on screen", () => {
  const window = rowWindow(
    TEN_ROWS_OF_THREE,
    { top: -50, bottom: 250 },
    NO_EXTRA_ROWS,
  );

  expect(window).toEqual({ firstRow: 0, rows: 10, start: 0, end: 9 });
});

test("leaves out the rows scrolled past", () => {
  const window = rowWindow(
    TEN_ROWS_OF_THREE,
    { top: 420, bottom: 610 },
    NO_EXTRA_ROWS,
  );

  expect(window).toEqual({ firstRow: 4, rows: 10, start: 12, end: 21 });
});

test("keeps extra rows on either side of the screen", () => {
  const window = rowWindow(TEN_ROWS_OF_THREE, { top: 420, bottom: 610 }, 2);

  expect(window).toEqual({ firstRow: 2, rows: 10, start: 6, end: 27 });
});

test("ends at the last item when the last row isn't full", () => {
  const window = rowWindow(
    { count: 29, columns: 3, rowStride: ROW_STRIDE },
    { top: 800, bottom: 1200 },
    NO_EXTRA_ROWS,
  );

  expect(window).toEqual({ firstRow: 8, rows: 10, start: 24, end: 29 });
});

test("lays out no items while the grid is far below the screen", () => {
  const window = rowWindow(
    TEN_ROWS_OF_THREE,
    { top: -900, bottom: -100 },
    NO_EXTRA_ROWS,
  );

  expect(window).toEqual({ firstRow: 0, rows: 10, start: 0, end: 0 });
});

test("lays out no items once the grid is far above the screen", () => {
  const window = rowWindow(
    TEN_ROWS_OF_THREE,
    { top: 1500, bottom: 2300 },
    NO_EXTRA_ROWS,
  );

  expect(window).toEqual({ firstRow: 10, rows: 10, start: 30, end: 30 });
});

test("counts a part-filled last row as a row", () => {
  const window = rowWindow(
    { count: 31, columns: 3, rowStride: ROW_STRIDE },
    { top: 0, bottom: 100 },
    NO_EXTRA_ROWS,
  );

  expect(window.rows).toBe(11);
});

test("lays out nothing for an empty grid", () => {
  const window = rowWindow(
    { count: 0, columns: 3, rowStride: ROW_STRIDE },
    { top: 0, bottom: 800 },
    NO_EXTRA_ROWS,
  );

  expect(window).toEqual({ firstRow: 0, rows: 0, start: 0, end: 0 });
});

const TWENTY_ROWS: GridShape = { count: 20, columns: 1, rowStride: ROW_STRIDE };
const THREE_TOGETHER = 3;

function rowsAt(top: number): { start: number; end: number } {
  const { start, end } = rowWindow(
    TWENTY_ROWS,
    { top, bottom: top + 250 },
    1,
    THREE_TOGETHER,
  );
  return { start, end };
}

test("keeps the same rows until a whole group has come or gone", () => {
  const scrolled = [400, 450, 499, 500, 550].map(rowsAt);

  expect(scrolled).toEqual(scrolled.map(() => ({ start: 3, end: 9 })));
});

test("swaps a whole group of rows at once", () => {
  expect(rowsAt(700)).toEqual({ start: 6, end: 12 });
});

for (const count of [19, 20]) {
  test(`ends at the last of ${String(count)} rows, though its group isn't full`, () => {
    const window = rowWindow(
      { ...TWENTY_ROWS, count },
      { top: (count - 3) * ROW_STRIDE, bottom: count * ROW_STRIDE },
      1,
      THREE_TOGETHER,
    );

    expect(window).toEqual({
      firstRow: 15,
      rows: count,
      start: 15,
      end: count,
    });
  });
}

for (const { kept, drawn, where } of [
  { where: "no row", kept: undefined, drawn: [{ start: 40, end: 60 }] },
  {
    where: "a row far above",
    kept: 10,
    drawn: [
      { start: 8, end: 13 },
      { start: 40, end: 60 },
    ],
  },
  {
    where: "a row far below",
    kept: 90,
    drawn: [
      { start: 40, end: 60 },
      { start: 88, end: 93 },
    ],
  },
  { where: "a row in the middle", kept: 50, drawn: [{ start: 40, end: 60 }] },
  { where: "the first row shown", kept: 40, drawn: [{ start: 38, end: 60 }] },
  { where: "the last row shown", kept: 59, drawn: [{ start: 40, end: 62 }] },
  {
    where: "a row whose neighbours end where the shown ones start",
    kept: 37,
    drawn: [{ start: 35, end: 60 }],
  },
  {
    where: "the list's first row",
    kept: 0,
    drawn: [
      { start: 0, end: 3 },
      { start: 40, end: 60 },
    ],
  },
  {
    where: "the list's last row",
    kept: 99,
    drawn: [
      { start: 40, end: 60 },
      { start: 97, end: 100 },
    ],
  },
]) {
  test(`draws ${where} kept beside the rows shown`, () => {
    expect(
      withKeptRow({ start: 40, end: 60 }, kept, { beside: 2, count: 100 }),
    ).toEqual(drawn);
  });
}

for (const { where, row, rows } of [
  { where: "in the middle", row: 50, rows: { start: 48, end: 53 } },
  { where: "at the start", row: 0, rows: { start: 0, end: 3 } },
  { where: "at the end", row: 99, rows: { start: 97, end: 100 } },
]) {
  test(`takes the rows beside one ${where} of the list`, () => {
    expect(withThoseBeside(row, { beside: 2, count: 100 })).toEqual(rows);
  });
}

for (const { where, around, before, after } of [
  {
    where: "before those shown",
    around: { start: 10, end: 15 },
    before: { start: 10, end: 15 },
    after: { start: 60, end: 60 },
  },
  {
    where: "after those shown",
    around: { start: 70, end: 75 },
    before: { start: 40, end: 40 },
    after: { start: 70, end: 75 },
  },
  {
    where: "across the first shown",
    around: { start: 38, end: 43 },
    before: { start: 38, end: 40 },
    after: { start: 60, end: 60 },
  },
  {
    where: "across the last shown",
    around: { start: 58, end: 63 },
    before: { start: 40, end: 40 },
    after: { start: 60, end: 63 },
  },
  {
    where: "among those shown",
    around: { start: 48, end: 53 },
    before: { start: 40, end: 40 },
    after: { start: 60, end: 60 },
  },
]) {
  test(`splits off the rows ${where}`, () => {
    expect(outsideOf({ start: 40, end: 60 }, around)).toEqual({
      before,
      after,
    });
  });
}
