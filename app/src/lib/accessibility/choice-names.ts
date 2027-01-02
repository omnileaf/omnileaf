import { m } from "#lib/paraglide/messages.js";

import type { TextSize } from "./text-size-choice.svelte.ts";
import type { LongPressLength } from "./touch-choices.svelte.ts";

export const TEXT_SIZE_NAMES = {
  system: m.accessibility_text_size_system,
  larger: m.accessibility_text_size_larger,
  largest: m.accessibility_text_size_largest,
} satisfies Record<TextSize, () => string>;

export const LONG_PRESS_NAMES = {
  short: m.accessibility_long_press_short,
  medium: m.accessibility_long_press_medium,
  long: m.accessibility_long_press_long,
} satisfies Record<LongPressLength, () => string>;
