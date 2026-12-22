import type { PageFilter } from "./reader-settings.svelte.ts";

export const PAGE_FILTER_CSS = {
  original: undefined,
  paper: "sepia(.24) saturate(.85) brightness(.96)",
  sepia: "sepia(.94)",
  greyscale: "grayscale(1)",
  highContrast: "contrast(1.38)",
} satisfies Record<PageFilter, string | undefined>;
