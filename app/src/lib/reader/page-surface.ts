import type { ReaderBackground } from "./reader-settings.svelte.ts";

export type PageSurface = "pageCell" | ReaderBackground;

export const SURFACE_THEMES = {
  pageCell: "dark",
  black: "dark",
  grey: "dark",
  white: "light",
} as const satisfies Record<PageSurface, "dark" | "light">;
