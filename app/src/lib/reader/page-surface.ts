import type { ReaderBackground } from "./reader-settings.svelte.ts";

export type PageSurface = "pageCell" | "lightPageCell" | ReaderBackground;

export const SURFACE_THEMES = {
  pageCell: "dark",
  lightPageCell: "light",
  black: "dark",
  grey: "dark",
  white: "light",
} as const satisfies Record<PageSurface, "dark" | "light">;

export const BLANK_PAGE_LOOK =
  "flex items-center justify-center bg-reader-grey text-body font-semibold text-on-reader android:font-medium";

export const READER_GROUNDS = {
  black: "bg-reader-black",
  grey: "bg-reader-grey",
  white: "bg-reader-white",
} as const satisfies Record<ReaderBackground, string>;

export interface PageCellLook {
  readonly ground: string;
  readonly surface: PageSurface;
}

const DARK_PAGE_CELL: PageCellLook = {
  ground: "bg-reader-page",
  surface: "pageCell",
};

export const PAGE_CELLS = {
  black: DARK_PAGE_CELL,
  grey: DARK_PAGE_CELL,
  white: { ground: "bg-reader-page-light", surface: "lightPageCell" },
} as const satisfies Record<ReaderBackground, PageCellLook>;

export function pageCellOf(
  background: ReaderBackground,
  followsBackground: boolean,
): PageCellLook {
  return followsBackground ? PAGE_CELLS[background] : DARK_PAGE_CELL;
}
