import { expect, it } from "vitest";

import { foldedColumns } from "./table-columns.ts";

it.each([
  { width: 690, scale: 1, dates: false, pages: false },
  { width: 690, scale: 1.5, dates: false, pages: false },
  { width: 690, scale: 2, dates: true, pages: false },
  { width: 590, scale: 1, dates: false, pages: false },
  { width: 590, scale: 2, dates: true, pages: true },
  { width: 434, scale: 1, dates: true, pages: false },
  { width: 434, scale: 2, dates: true, pages: true },
])(
  "leaves a book's name room in a table $width px wide at text $scale",
  ({ width, scale, dates, pages }) => {
    expect(foldedColumns(width, scale)).toEqual({ dates, pages });
  },
);
