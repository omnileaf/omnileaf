import { m } from "#lib/paraglide/messages.js";
import type { ReadingModeChoice } from "#lib/reader/reading-direction.svelte.ts";
import type { BuiltInPresetId } from "#lib/reader/reading-presets.svelte.ts";
import type { TapZones } from "#lib/reader/reader-settings.svelte.ts";

import type { TapZoneAction } from "./tap-zone-mapping.ts";

export const TAP_ZONE_ACTION_NAMES = {
  previous: m.reader_previous_page,
  controls: m.reader_tap_zone_menu,
  next: m.reader_next_page,
} satisfies Record<TapZoneAction, () => string>;

export const READING_MODE_NAMES = {
  automatic: m.reader_direction_automatic,
  leftToRight: m.reader_left_to_right,
  rightToLeft: m.reader_right_to_left,
  longStrip: m.reader_long_strip,
} satisfies Record<ReadingModeChoice, () => string>;

export const BUILT_IN_PRESET_NAMES = {
  comics: m.reader_preset_comics,
  manga: m.reader_preset_manga,
  wideScans: m.reader_preset_wide_scans,
} satisfies Record<BuiltInPresetId, () => string>;

export const TAP_ZONE_NAMES = {
  edges: m.reader_tap_zones_edges,
  lShape: m.reader_tap_zones_l,
  leftHand: m.reader_tap_zones_left_hand,
  rightHand: m.reader_tap_zones_right_hand,
  custom: m.reader_tap_zones_custom,
  off: m.reader_tap_zones_off,
} satisfies Record<TapZones, () => string>;
