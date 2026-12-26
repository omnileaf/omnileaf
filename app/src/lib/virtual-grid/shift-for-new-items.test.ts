import { expect, test } from "vitest";

import { shiftForNewItems } from "./shift-for-new-items";
import { RowHeights } from "./stack-window";

const STRIDE = 100;
const TALL = 130;

interface List {
  readonly items: readonly string[];
  readonly columns?: number;
  readonly tall?: readonly number[];
}

function namesTo(count: number): readonly string[] {
  return Array.from({ length: count }, (_, index) => `item ${String(index)}`);
}

function heightsOf({ items, columns = 1, tall = [] }: List): RowHeights {
  return new RowHeights(
    {
      count: Math.ceil(items.length / columns),
      isHeading: [],
      strides: { row: STRIDE, heading: STRIDE },
    },
    new Map(tall.map((row) => [row, TALL])),
  );
}

function shiftBetween(
  before: List & { readonly shift?: number },
  now: List,
  top: number,
): number | undefined {
  return shiftForNewItems(
    {
      heights: heightsOf(before),
      shift: before.shift ?? 0,
      items: before.items,
      columns: before.columns ?? 1,
    },
    { top, bottom: top + 3 * STRIDE },
    {
      heights: heightsOf(now),
      columns: now.columns ?? 1,
      indexOf: (item) => {
        const index = now.items.indexOf(item);
        return index === -1 ? undefined : index;
      },
    },
  );
}

const ITEMS = namesTo(40);

test("takes a new row out of the space above", () => {
  expect(
    shiftBetween({ items: ITEMS }, { items: ["new", ...ITEMS] }, 1000),
  ).toBe(-STRIDE);
});

test("gives back the space of a row gone from above", () => {
  expect(shiftBetween({ items: ITEMS }, { items: ITEMS.slice(1) }, 1000)).toBe(
    STRIDE,
  );
});

test("goes on from the shift there was, and from rows no longer known by their heights", () => {
  expect(
    shiftBetween(
      { items: ITEMS, tall: [2, 3], shift: -60 },
      { items: ["new", ...ITEMS] },
      1000,
    ),
  ).toBe(-STRIDE);
});

test("keeps the same shift as more items come below", () => {
  expect(
    shiftBetween({ items: ITEMS, shift: -40 }, { items: namesTo(80) }, 1000),
  ).toBe(-40);
});

test("leaves rows of several items where they are as one more comes above", () => {
  expect(
    shiftBetween(
      { items: ITEMS, columns: 3 },
      { items: ["new", ...ITEMS], columns: 3 },
      500,
    ),
  ).toBe(0);
  expect(
    shiftBetween(
      { items: ITEMS, columns: 3 },
      { items: ITEMS.slice(1), columns: 3 },
      500,
    ),
  ).toBe(0);
});

test("goes by the next item on the screen that is still there", () => {
  expect(
    shiftBetween({ items: ITEMS }, { items: ITEMS.toSpliced(10, 2) }, 1000),
  ).toBe(2 * STRIDE);
});

test("starts afresh with none of the items on the screen left", () => {
  expect(
    shiftBetween({ items: ITEMS }, { items: ["another"] }, 1000),
  ).toBeUndefined();
});

test("starts afresh in a list seen from its start", () => {
  expect(
    shiftBetween({ items: ITEMS }, { items: ["new", ...ITEMS] }, 0),
  ).toBeUndefined();
});

test("holds the end of a list that is above the screen", () => {
  expect(
    shiftBetween({ items: ITEMS }, { items: ["new", ...ITEMS] }, 5000),
  ).toBe(-STRIDE);
});

test("keeps the shift where the items looked at have not come yet", () => {
  const items = ITEMS.slice(0, 5);
  expect(
    shiftForNewItems(
      { heights: heightsOf({ items: ITEMS }), shift: -40, items, columns: 1 },
      { top: 1000, bottom: 1300 },
      {
        heights: heightsOf({ items: ITEMS }),
        columns: 1,
        indexOf: (item) => ITEMS.indexOf(item),
      },
    ),
  ).toBe(-40);
});
