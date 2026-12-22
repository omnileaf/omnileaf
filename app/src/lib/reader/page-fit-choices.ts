import { m } from "#lib/paraglide/messages.js";

import { PAGE_FITS, type PageFit } from "./reader-settings.svelte.ts";

const LABELS = {
  screen: m.reader_fit_screen,
  width: m.reader_fit_width,
  height: m.reader_fit_height_choice,
  original: m.reader_fit_original,
} satisfies Record<PageFit, () => string>;

export function pageFitChoices(): readonly { value: PageFit; label: string }[] {
  return PAGE_FITS.map((value) => ({ value, label: LABELS[value]() }));
}
