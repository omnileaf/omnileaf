import { anchorOf, type PlacedRows, rowsShown } from "./row-shift";
import type { Seen } from "./row-window";
import type { RowHeights } from "./stack-window";

/** Rows as they stand on the page, and the items in them. */
export interface LaidOut<Item> extends PlacedRows {
  readonly items: readonly Item[];
  readonly columns: number;
}

export interface NewRows<Item> {
  readonly heights: RowHeights;
  readonly columns: number;
  readonly indexOf: (item: Item) => number | undefined;
}

interface Place {
  readonly row: number;
  readonly end: number;
  readonly columns: number;
}

/** The items on the screen in the order to look for them: the middle of a row first, since it stays in that row when one more or one fewer comes before it. */
function itemsLookedAt({ row, end, columns }: Place): readonly number[] {
  const from = row * columns;
  const middle = from + Math.floor(columns / 2);
  const indexes = Array.from(
    { length: (end - row) * columns },
    (_, at) => from + at,
  );
  return [
    ...indexes.filter((index) => index >= middle && index < from + columns),
    ...indexes.filter((index) => index < middle).toReversed(),
    ...indexes.filter((index) => index >= from + columns),
  ];
}

/** How far to shift the rows of a list that has other items now, so the ones on the screen stay in place. A list seen from its start, or with none of its items left, starts afresh. */
export function shiftForNewItems<Item>(
  before: LaidOut<Item>,
  seen: Seen,
  { heights, columns, indexOf }: NewRows<Item>,
): number | undefined {
  if (seen.top <= 0) {
    return undefined;
  }
  const anchor = anchorOf(before, seen);
  if (anchor.kind === "end") {
    return anchor.at - heights.offsetOf(heights.count);
  }
  const { row } = anchor;
  if (row * before.columns >= before.items.length) {
    return before.shift;
  }
  const { end } = rowsShown(before, seen);
  const looked = itemsLookedAt({ row, end, columns: before.columns });
  for (const index of looked) {
    const item = before.items[index];
    const now = item === undefined ? undefined : indexOf(item);
    if (now !== undefined) {
      const stood =
        before.heights.offsetOf(Math.floor(index / before.columns)) +
        before.shift;
      return stood - heights.offsetOf(Math.floor(now / columns));
    }
  }
  return undefined;
}
