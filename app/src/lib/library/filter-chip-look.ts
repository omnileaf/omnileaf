import type { Platform } from "#lib/ipc/bindings.ts";

export interface FilterChipLook {
  readonly chip: string;
  readonly more: string;
  readonly moreLabel: (count: number) => string;
  readonly removeSize: number;
}

const spacedMoreLabel = (count: number): string => `+ ${String(count)}`;

const NATIVE_TYPE =
  "text-native-button/native-button font-native-button tracking-native-button";

export const TODAYS_FILTER_CHIP_LOOK: FilterChipLook = {
  chip: "ps-search-chip-start pe-2xs block-search-chip",
  more: "shrink-0 rounded-control border border-border bg-card px-sm text-small font-medium block-search-chip touch:touch-target-around",
  moreLabel: spacedMoreLabel,
  removeSize: 12,
};

export const NATIVE_FILTER_CHIP_LOOK: FilterChipLook = {
  chip: `rounded-full border-0 bg-native-button-outline ps-md pe-sm ${NATIVE_TYPE} block-native-segment`,
  more: `shrink-0 rounded-full border-0 bg-native-button-outline px-md ${NATIVE_TYPE} block-native-segment touch:touch-target-around`,
  moreLabel: spacedMoreLabel,
  removeSize: 12,
};

export const ANDROID_FILTER_CHIP_LOOK: FilterChipLook = {
  chip: `rounded-native-segment border border-native-button-outline-edge ps-md pe-sm text-muted ${NATIVE_TYPE} block-auto min-block-native-button-small`,
  more: `shrink-0 justify-center rounded-native-segment border border-native-button-outline-edge px-md text-muted ${NATIVE_TYPE} block-auto min-block-native-button-small touch:touch-target-around`,
  moreLabel: (count) => `+${String(count)}`,
  removeSize: 18,
};

export const MACOS_FILTER_CHIP_LOOK: FilterChipLook = {
  chip: `rounded-native-button border-0 bg-native-accent-soft text-native-accent-text ps-native-detail-chip-inline pe-sm ${NATIVE_TYPE} block-auto min-block-native-button`,
  more: TODAYS_FILTER_CHIP_LOOK.more,
  moreLabel: spacedMoreLabel,
  removeSize: 10,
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
  if (phone === "android") {
    return ANDROID_FILTER_IN_USE_LOOK;
  }
  return phone === "ios" ? NATIVE_FILTER_CHIP_LOOK : TODAYS_FILTER_CHIP_LOOK;
}
