import type { Seen } from "./row-window";
import { firstIndexWhere, type RowHeights } from "./stack-window";

/** Rows laid out `shift` px below where their heights alone put them, which is what the empty space above them has taken up. */
export interface PlacedRows {
  readonly heights: RowHeights;
  readonly shift: number;
}

/** What stays where it is on the screen while the heights of rows change. */
export type Anchor =
  | {
      readonly kind: "row";
      readonly row: number;
      readonly at: number;
      /** Whether the row had been measured, and so was where it seemed to be. */
      readonly isKnown: boolean;
    }
  | { readonly kind: "end"; readonly at: number };

/** The rows on the screen, `end` counting the end of the list as one more. */
export interface RowsShown {
  readonly first: number;
  readonly end: number;
}

export type ShiftDue = "none" | "at rest" | "now" | "unseen";

export function rowsShown(
  { heights, shift }: PlacedRows,
  { top, bottom }: Seen,
): RowsShown {
  return {
    first: heights.rowAt(top - shift),
    end: firstIndexWhere(
      heights.count + 1,
      (row) => heights.offsetOf(row) + shift >= bottom,
    ),
  };
}

export function isStillShown(before: RowsShown, now: RowsShown): boolean {
  return before.first < now.end && now.first < before.end;
}

/** The first row on the screen whose place was known, or else the end of the list where that shows, since whatever follows it was drawn too. */
export function anchorOf(placed: PlacedRows, seen: Seen): Anchor {
  const { heights, shift } = placed;
  const { first, end } = rowsShown(placed, seen);
  const at = (row: number): number => heights.offsetOf(row) + shift;
  for (let row = first; row < Math.min(end, heights.count); row += 1) {
    if (heights.isMeasured(row)) {
      return { kind: "row", row, at: at(row), isKnown: true };
    }
  }
  return end > heights.count || first >= heights.count
    ? { kind: "end", at: at(heights.count) }
    : { kind: "row", row: first, at: at(first), isKnown: false };
}

/** Whether the rows can go on standing where they do: only until a gap or a cut-off row would show at the start of the list, and no longer than it takes the page to rest once they come near it. */
export function shiftDue(
  { heights, shift }: PlacedRows,
  { top, bottom }: Seen,
  extraRows: number,
): ShiftDue {
  if (shift === 0) {
    return "none";
  }
  if (bottom <= 0) {
    return "unseen";
  }
  const first = heights.rowAt(top - shift);
  const nearest = Math.max(first - extraRows, 0);
  if (shift > 0) {
    if (top < shift) {
      return "now";
    }
    return nearest === 0 ? "at rest" : "none";
  }
  if (heights.offsetOf(first) + shift < 0) {
    return "now";
  }
  return heights.offsetOf(nearest) + shift < 0 ? "at rest" : "none";
}
