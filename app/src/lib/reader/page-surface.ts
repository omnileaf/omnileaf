import type { ReaderBackground } from "./reader-settings.svelte.ts";

export type PageSurface = "pageCell" | ReaderBackground;

export const SURFACE_THEMES = {
  pageCell: "dark",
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
