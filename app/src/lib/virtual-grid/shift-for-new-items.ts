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

/** How many rows above and below the screen also tell how the list moved, for when most of what is on the screen went elsewhere. */
const ROWS_AROUND = 3;

function span(from: number, to: number): readonly number[] {
  return Array.from({ length: Math.max(to - from, 0) }, (_, at) => from + at);
}

/** The items on the screen in the order to hold on to them, then those around it: the middle of a row first, since it stays in that row when one more or one fewer comes before it. */
function itemsLookedAt({ row, end, columns }: Place): readonly number[] {
  const from = row * columns;
  const middle = from + Math.floor(columns / 2);
  return [
    ...span(middle, from + columns),
    ...span(from, middle).toReversed(),
    ...span(from + columns, (end + ROWS_AROUND) * columns),
    ...span(Math.max(from - ROWS_AROUND * columns, 0), from).toReversed(),
  ];
}

/** How far most of the items moved in the list, or of as many, those that moved more like the rest. */
function mostCommon(moves: readonly number[]): number | undefined {
  const times = new Map<number, number>();
  for (const move of moves) {
    times.set(move, (times.get(move) ?? 0) + 1);
  }
  const median =
    moves.toSorted((a, b) => a - b)[Math.floor((moves.length - 1) / 2)] ?? 0;
  const [most] = [...times].toSorted(
    ([a, timesOfA], [b, timesOfB]) =>
      timesOfB - timesOfA || Math.abs(a - median) - Math.abs(b - median),
  );
  return most?.[0];
}

/** Rows shifted so that what is on the screen stays in place, and the row that tells whether it does, unless the end of the list does. */
interface HeldThrough {
  readonly shift: number;
  readonly row?: number;
}

/** How to shift the rows of a list that has other items now so that most on the screen stay in place, or `undefined` to start afresh: in a list seen from its start, or with none of its items left. */
export function shiftForNewItems<Item>(
  before: LaidOut<Item>,
  seen: Seen,
  { heights, columns, indexOf }: NewRows<Item>,
): HeldThrough | undefined {
  if (seen.top <= 0) {
    return undefined;
  }
  const anchor = anchorOf(before, seen);
  if (anchor.kind === "end") {
    return { shift: anchor.at - heights.offsetOf(heights.count) };
  }
  const { row } = anchor;
  if (row * before.columns >= before.items.length) {
    return { shift: before.shift };
  }
  const { end } = rowsShown(before, seen);
  const looked = itemsLookedAt({ row, end, columns: before.columns });
  const moved = looked.flatMap((index) => {
    const item = before.items[index];
    const now = item === undefined ? undefined : indexOf(item);
    return now === undefined ? [] : [{ index, now }];
  });
  const most = mostCommon(moved.map(({ index, now }) => now - index));
  const held = moved.find(({ index, now }) => now - index === most);
  if (held === undefined) {
    return undefined;
  }
  const stood =
    before.heights.offsetOf(Math.floor(held.index / before.columns)) +
    before.shift;
  const stands = Math.floor(held.now / columns);
  return { shift: stood - heights.offsetOf(stands), row: stands };
}
