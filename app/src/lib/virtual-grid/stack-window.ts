import type { Lead } from "./lead";
import type { Seen } from "./row-window";

export interface Strides {
  readonly row: number;
  readonly heading: number;
}

export interface RowLayout {
  readonly count: number;
  readonly isHeading: readonly boolean[];
  readonly strides: Strides;
  /** The gap that a row's stride takes in and the last row has none of. */
  readonly gapLeftOut?: number;
}

export interface StackWindow {
  readonly start: number;
  readonly end: number;
  readonly before: number;
  readonly size: number;
}

/** Keeps running totals of the heights in a tree, so placing or changing one row takes as many steps as the list has doublings and not as many as it has rows. */
export class RowHeights {
  readonly #layout: RowLayout;
  readonly #totals: Float64Array;
  readonly #measured = new Map<number, number>();

  constructor(
    layout: RowLayout,
    measurements: ReadonlyMap<number, number> = new Map(),
  ) {
    this.#layout = layout;
    for (const [row, height] of measurements) {
      if (row >= 0 && row < layout.count) {
        this.#measured.set(row, height);
      }
    }
    this.#totals = totalsOf(layout.count, (row) => this.heightOf(row));
  }

  get count(): number {
    return this.#layout.count;
  }

  /** The height taken for a row not measured yet, which no other row's changes. */
  get expected(): number {
    return this.#layout.strides.row;
  }

  isMeasured(row: number): boolean {
    return this.#measured.has(row);
  }

  heightOf(row: number): number {
    const { count, isHeading, strides, gapLeftOut = 0 } = this.#layout;
    return (
      this.#measured.get(row) ??
      (isHeading[row] === true ? strides.heading : strides.row) -
        (row === count - 1 ? gapLeftOut : 0)
    );
  }

  measure(row: number, height: number): void {
    this.#refuseOutside(row, this.count - 1);
    const change = height - this.heightOf(row);
    this.#measured.set(row, height);
    for (let at = row + 1; at <= this.count; at += lowestBit(at)) {
      this.#totals[at] = (this.#totals[at] ?? 0) + change;
    }
  }

  offsetOf(row: number): number {
    this.#refuseOutside(row, this.count);
    let offset = 0;
    for (let at = row; at > 0; at -= lowestBit(at)) {
      offset += this.#totals[at] ?? 0;
    }
    return offset;
  }

  rowAt(offset: number): number {
    return firstIndexWhere(
      this.count,
      (row) => this.offsetOf(row + 1) > offset,
    );
  }

  #refuseOutside(row: number, last: number): void {
    if (row < 0 || row > last) {
      throw new RangeError(
        `row ${String(row)} is outside a list of ${String(this.count)}`,
      );
    }
  }
}

function lowestBit(at: number): number {
  return at & -at;
}

function totalsOf(
  count: number,
  heightOf: (row: number) => number,
): Float64Array {
  const totals = new Float64Array(count + 1);
  for (let at = 1; at <= count; at += 1) {
    const total = (totals[at] ?? 0) + heightOf(at - 1);
    totals[at] = total;
    const around = at + lowestBit(at);
    if (around <= count) {
      totals[around] = (totals[around] ?? 0) + total;
    }
  }
  return totals;
}

export function medianOf(values: readonly number[]): number | undefined {
  const sorted = values.toSorted((one, other) => one - other);
  const lowerMiddle = sorted[Math.floor((sorted.length - 1) / 2)];
  const upperMiddle = sorted[Math.ceil((sorted.length - 1) / 2)];
  return lowerMiddle === undefined || upperMiddle === undefined
    ? undefined
    : (lowerMiddle + upperMiddle) / 2;
}

export function firstIndexWhere(
  count: number,
  isPast: (index: number) => boolean,
): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (isPast(middle)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
}

/** Counts on past either end of the list in rows of the expected height, so a list far off the screen draws none. */
function rowsAround(heights: RowHeights, { top, bottom }: Seen): Seen {
  const expected = Math.max(1, heights.expected);
  const end = heights.offsetOf(heights.count);
  return {
    top:
      top > end
        ? heights.count + Math.floor((top - end) / expected)
        : heights.rowAt(top),
    bottom:
      bottom < 0
        ? Math.ceil(bottom / expected)
        : firstIndexWhere(
            heights.count,
            (row) => heights.offsetOf(row) >= bottom,
          ),
  };
}

const NEAREST_ROWS = 2;

interface Placement {
  readonly shift?: number;
  /** Whether a list far off the screen still draws the two rows nearest to it. */
  readonly keepsNearest?: boolean;
}

/** The rows to draw, each `shift` px below where the heights alone put it. Rows that would start above the list itself wait until the shift is gone. */
export function stackWindow(
  heights: RowHeights,
  seen: Seen,
  extraRows: Lead | number,
  { shift = 0, keepsNearest = false }: Placement = {},
): StackWindow {
  const { count } = heights;
  const { above, below } =
    typeof extraRows === "number"
      ? { above: extraRows, below: extraRows }
      : extraRows;
  const reached = rowsAround(heights, {
    top: seen.top - shift,
    bottom: seen.bottom - shift,
  });
  const wanted = {
    start: reached.top - above,
    end: reached.bottom + below,
  };
  const around = keepsNearest
    ? {
        start: Math.min(wanted.start, count - NEAREST_ROWS),
        end: Math.max(wanted.end, NEAREST_ROWS),
      }
    : wanted;
  const lowest = shift < 0 ? firstRowInside(heights, shift) : 0;
  const start = Math.min(Math.max(around.start, lowest), count);
  const end = Math.min(Math.max(around.end, start), count);
  return {
    start,
    end,
    before: Math.max(0, heights.offsetOf(start) + shift),
    size: Math.max(0, heights.offsetOf(count) + shift),
  };
}

function firstRowInside(heights: RowHeights, shift: number): number {
  return firstIndexWhere(
    heights.count,
    (row) => heights.offsetOf(row) + shift >= 0,
  );
}
