import type { PageFilter } from "./reader-settings.svelte.ts";

/** Every filter names the same functions in the same order, as a browser eases only between lists that match. */
export const PAGE_FILTER_CSS = {
  original: undefined,
  paper: "grayscale(0) sepia(.24) saturate(.85) brightness(.96) contrast(1)",
  sepia: "grayscale(0) sepia(.94) saturate(1) brightness(1) contrast(1)",
  greyscale: "grayscale(1) sepia(0) saturate(1) brightness(1) contrast(1)",
  highContrast:
    "grayscale(0) sepia(0) saturate(1) brightness(1) contrast(1.38)",
} satisfies Record<PageFilter, string | undefined>;

/** Lets a page take on or drop its filter over a moment on an Android phone. */
export const PAGE_FILTER_MOTION =
  "android:max-medium:motion-reader:transition-[filter] android:max-medium:motion-reader:duration-effects android:max-medium:motion-reader:ease-effects";

/** Has the graphics card draw a page's filter, as WebKit otherwise works it out on the thread that also scrolls and answers taps. */
export const PAGE_FILTER_LAYER =
  "ios:will-change-[filter] linux:will-change-[filter] macos:will-change-[filter]";
