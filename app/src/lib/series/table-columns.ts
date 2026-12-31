const PX_PER_REM = 16;
const FIXED_REMS = 2.75 + 3.5;
const ADDED_REMS = 6.5;
const PAGES = { least: 4, perScale: 3.25 };
const PROGRESS = { least: 7.875, perScale: 6.5 };
const LEAST_BOOK_REMS = 6.25;

export interface FoldedColumns {
  readonly dates: boolean;
  readonly pages: boolean;
}

function grown({ least, perScale }: typeof PAGES, textScale: number): number {
  return Math.max(least, perScale * textScale);
}

/** Which of a narrow Android table's columns go under the book's name, so the name keeps room however large the text is. */
export function foldedColumns(
  tableWidth: number,
  textScale: number,
): FoldedColumns {
  const least = LEAST_BOOK_REMS * textScale;
  const allButDatesAndPages =
    tableWidth / PX_PER_REM - FIXED_REMS - grown(PROGRESS, textScale);
  const besidePages = allButDatesAndPages - grown(PAGES, textScale);
  return {
    dates: besidePages - ADDED_REMS * textScale < least,
    pages: besidePages < least,
  };
}
