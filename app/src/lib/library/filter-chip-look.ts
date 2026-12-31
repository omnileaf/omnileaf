import type { Platform } from "#lib/ipc/bindings.ts";
import { unitList } from "#lib/language/unit-list.ts";
import { m } from "#lib/paraglide/messages.js";

export interface FilterChipLook {
  readonly chip: string;
  readonly more: string;
  readonly moreLabel: (count: number) => string;
  readonly moreName: (folded: readonly string[]) => string;
  readonly remove: string;
  readonly removeName: (filter: string) => string;
  readonly removeSize: number;
}

const spacedMoreLabel = (count: number): string => `+ ${String(count)}`;

const countedMoreName = (folded: readonly string[]): string =>
  m.library_more_filters({ count: folded.length });

const removeByName = (filter: string): string =>
  m.library_remove_filter({ filter });

const CHIP_REMOVE =
  "block-chip-remove inline-chip-remove touch:touch-target-around";

const NATIVE_TYPE =
  "text-native-button/native-button font-native-button tracking-native-button";

export const TODAYS_FILTER_CHIP_LOOK: FilterChipLook = {
  chip: "ps-search-chip-start pe-2xs block-auto min-block-search-chip",
  more: "shrink-0 rounded-control border border-border bg-card px-sm text-small font-medium block-auto min-block-search-chip touch:touch-target-around",
  moreLabel: spacedMoreLabel,
  moreName: countedMoreName,
  remove: CHIP_REMOVE,
  removeName: removeByName,
  removeSize: 12,
};

export const NATIVE_FILTER_CHIP_LOOK: FilterChipLook = {
  chip: `rounded-full border-0 bg-native-button-outline ps-md pe-sm ${NATIVE_TYPE} block-auto min-block-native-segment`,
  more: `shrink-0 rounded-full border-0 bg-native-button-outline px-md ${NATIVE_TYPE} block-auto min-block-native-segment touch:touch-target-around`,
  moreLabel: spacedMoreLabel,
  moreName: countedMoreName,
  remove: CHIP_REMOVE,
  removeName: removeByName,
  removeSize: 12,
};

export const ANDROID_FILTER_CHIP_LOOK: FilterChipLook = {
  chip: `gap-sm rounded-native-segment border-0 bg-transparent ps-md pe-xs text-muted inset-ring inset-ring-native-button-outline-edge ${NATIVE_TYPE} block-auto min-block-native-button-small`,
  more: `shrink-0 justify-center rounded-native-segment border-0 px-md text-muted min-inline-native-target inset-ring inset-ring-native-button-outline-edge ${NATIVE_TYPE} block-auto min-block-native-button-small touch:touch-target-around`,
  moreLabel: (count) => `+${String(count)}`,
  moreName: (folded) =>
    m.library_more_filters_named({
      count: folded.length,
      filters: unitList().format(folded),
    }),
  remove: "native-target block-xl inline-xl",
  removeName: (filter) => m.library_remove_filter_named({ filter }),
  removeSize: 18,
};

export const MACOS_FILTER_CHIP_LOOK: FilterChipLook = {
  chip: `rounded-native-button border-0 bg-native-accent-soft text-native-accent-text ps-native-detail-chip-inline pe-sm ${NATIVE_TYPE} block-auto min-block-native-button`,
  more: TODAYS_FILTER_CHIP_LOOK.more,
  moreLabel: spacedMoreLabel,
  moreName: countedMoreName,
  remove: CHIP_REMOVE,
  removeName: removeByName,
  removeSize: 10,
};

const LINUX_FILTER_CHIP_LOOK: FilterChipLook = {
  ...TODAYS_FILTER_CHIP_LOOK,
  chip: `${TODAYS_FILTER_CHIP_LOOK.chip} border-field bg-input-fill`,
  more: `${TODAYS_FILTER_CHIP_LOOK.more} border-field bg-input-fill`,
};

const ANDROID_FILTER_IN_USE_LOOK: FilterChipLook = {
  ...ANDROID_FILTER_CHIP_LOOK,
  chip: `${ANDROID_FILTER_CHIP_LOOK.chip} bg-transparent`,
};

export function filterChipLook(
  phone: "ios" | "android" | undefined,
  platform?: Platform,
): FilterChipLook {
  if (platform === "macos") {
    return MACOS_FILTER_CHIP_LOOK;
  }
  if (platform === "linux") {
    return LINUX_FILTER_CHIP_LOOK;
  }
  if (phone === "android") {
    return ANDROID_FILTER_IN_USE_LOOK;
  }
  return platform === "ios" ? NATIVE_FILTER_CHIP_LOOK : TODAYS_FILTER_CHIP_LOOK;
}
