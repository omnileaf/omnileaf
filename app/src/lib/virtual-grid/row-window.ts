export interface GridShape {
  readonly count: number;
  readonly columns: number;
  readonly rowStride: number;
}

export interface Seen {
  readonly top: number;
  readonly bottom: number;
}

export interface RowWindow {
  readonly firstRow: number;
  readonly rows: number;
  readonly start: number;
  readonly end: number;
}

export function rowWindow(
  shape: GridShape,
  seen: Seen,
  extraRows: number,
  rowsTogether = 1,
): RowWindow {
  const rows = Math.ceil(shape.count / shape.columns);
  const firstRow = clamp(
    groupsOf(
      rowsTogether,
      Math.floor(seen.top / shape.rowStride) - extraRows,
      Math.floor,
    ),
    0,
    rows,
  );
  const endRow = clamp(
    groupsOf(
      rowsTogether,
      Math.ceil(seen.bottom / shape.rowStride) + extraRows,
      Math.ceil,
    ),
    firstRow,
    rows,
  );
  return {
    firstRow,
    rows,
    start: firstRow * shape.columns,
    end: Math.min(shape.count, endRow * shape.columns),
  };
}

export interface RowRange {
  readonly start: number;
  readonly end: number;
}

export interface Beside {
  readonly beside: number;
  readonly count: number;
}

/** One of a list along with the ones right before and after it. */
export function withThoseBeside(
  index: number,
  { beside, count }: Beside,
): RowRange {
  return {
    start: clamp(index - beside, 0, count),
    end: clamp(index + beside + 1, 0, count),
  };
}

/** What a range has before and after the one shown. */
export function outsideOf(
  shown: RowRange,
  { start, end }: RowRange,
): { readonly before: RowRange; readonly after: RowRange } {
  return {
    before:
      start < shown.start
        ? { start, end: Math.min(end, shown.start) }
        : { start: shown.start, end: shown.start },
    after:
      end > shown.end
        ? { start: Math.max(start, shown.end), end }
        : { start: shown.end, end: shown.end },
  };
}

/** The rows to draw, in order: those shown, and the one kept with the rows beside it, in one range where they meet. */
export function withKeptRow(
  { start, end }: RowRange,
  kept: number | undefined,
  beside: Beside,
): readonly RowRange[] {
  if (kept === undefined) {
    return [{ start, end }];
  }
  const around = withThoseBeside(kept, beside);
  if (around.end < start) {
    return [around, { start, end }];
  }
  if (around.start > end) {
    return [{ start, end }, around];
  }
  return [
    { start: Math.min(start, around.start), end: Math.max(end, around.end) },
  ];
}

function groupsOf(
  rowsTogether: number,
  row: number,
  round: (groups: number) => number,
): number {
  return round(row / rowsTogether) * rowsTogether;
}

function clamp(value: number, lowest: number, highest: number): number {
  return Math.min(Math.max(value, lowest), highest);
}
