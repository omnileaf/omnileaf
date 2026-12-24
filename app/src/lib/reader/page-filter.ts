import type { PageFilter } from "./reader-settings.svelte.ts";

export const PAGE_FILTER_CSS = {
  original: undefined,
  paper: "sepia(.24) saturate(.85) brightness(.96)",
  sepia: "sepia(.94)",
  greyscale: "grayscale(1)",
  highContrast: "contrast(1.38)",
} satisfies Record<PageFilter, string | undefined>;

/** Lets a page take on or drop its filter over a moment on an Android phone. */
export const PAGE_FILTER_MOTION =
  "android:max-medium:motion-reader:transition-[filter] android:max-medium:motion-reader:duration-effects android:max-medium:motion-reader:ease-effects";
