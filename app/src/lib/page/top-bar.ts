import type { Platform } from "#lib/ipc/bindings.ts";
import type { IconName } from "#lib/icons/names.ts";

import {
  isAndroidTablet,
  isAndroidTabletUpright,
  type WidthClass,
} from "./breakpoints";
import { hasTopTabBar, isPhone } from "./platform";

/** An Android bar draws a button's shade 40 px wide and lets it be touched 4 px further out on every side. */
export const ANDROID_BAR_BUTTON =
  "android:native-target android:block-native-button android:inline-native-button";

export const NATIVE_TOP_BAR = {
  pageTitle:
    "flex items-center text-native-page-title leading-native-page-title font-native-page-title tracking-native-page-title text-native-on-top-bar min-block-native-top-bar android:text-native-bar-title android:leading-native-bar-title android:font-native-bar-title android:tracking-native-bar-title",
  largeTitle:
    "flex items-center text-native-large-title leading-native-large-title font-native-large-title tracking-native-large-title text-native-on-top-bar",
  barTitle:
    "text-native-bar-title leading-native-bar-title font-native-bar-title tracking-native-bar-title text-native-on-top-bar",
  barSubtitle:
    "block truncate text-muted text-native-bar-subtitle/native-bar-subtitle font-native-bar-subtitle tracking-native-bar-subtitle",
  countLine:
    "text-native-collection-count/native-collection-count font-native-collection-count tracking-native-collection-count",
  barButton: `shrink-0 rounded-full bg-native-bar-button ios:text-native-bar-button-label font-native-bar-button text-native-on-bar-button shadow-native-bar-button-lift ios:backdrop-blur-ios block-native-target inline-native-target ${ANDROID_BAR_BUTTON}`,
  barButtonRow:
    "flex shrink-0 items-center gap-md ios:max-medium:min-block-native-target *:shrink-0 *:rounded-full *:bg-native-bar-button *:font-native-bar-button *:text-native-on-bar-button *:shadow-native-bar-button-lift *:block-native-target *:inline-native-target ios:*:backdrop-blur-ios android:gap-none android:*:mx-xs android:*:block-native-button android:*:inline-native-button *:native-target",
  edge: "border-be-(length:--native-spacing-hairline) ios:max-medium:border-0",
  scrolled:
    "border-native-top-bar-scrolled-edge bg-native-top-bar-scrolled backdrop-blur-ios ios:max-medium:bg-transparent ios:max-medium:backdrop-blur-none ios:max-medium:scroll-edge-top",
  lift: "-mbs-native-top-bar-lift",
};

const PERCENT = 100;

export function partlyFilledBar(shown: number): string | undefined {
  if (shown <= 0 || shown >= 1) {
    return undefined;
  }
  return `color-mix(in srgb, var(--native-color-top-bar-scrolled) ${String(shown * PERCENT)}%, transparent)`;
}

export const ANDROID_BAR_TITLE_INSET = "ps-xs pe-sm";

const BAR_UNDER_ARROW_PX = 12;
const GAP_UNDER_READER_BAR_PX = 24;
const BACK_TOOLTIP_INSET_PX = 4;

function tooltipUnderArrow(gapPx: number) {
  return {
    side: "bottom",
    sideOffset: gapPx,
    align: "start",
    alignOffset: BACK_TOOLTIP_INSET_PX,
  } as const;
}

export const UNDER_ANDROID_READER_BAR = tooltipUnderArrow(
  BAR_UNDER_ARROW_PX + GAP_UNDER_READER_BAR_PX,
);

export const UNDER_ANDROID_TOP_APP_BAR = tooltipUnderArrow(BAR_UNDER_ARROW_PX);

export const ANDROID_PHONE_BACK_PRESS =
  "transition-shape [&:is(:active,[data-pointer-down])]:rounded-android-sm data-pointer-down:bg-pressed";

export const ANDROID_TOP_APP_BAR =
  "box-content pbs-safe-top min-block-native-top-bar";

/** The bar of a series' page in a window wider than a phone's, which ends where the page under it starts. */
export const WIDE_SERIES_BAR = "pbs-series-bar-top pbe-sm";

/** The bar that counts what is picked on an Android phone, and on a tablet on its side as low as the bar it stands in for. */
export function androidPickingBar(): string {
  return isAndroidTablet() && !isAndroidTabletUpright()
    ? WIDE_SERIES_BAR
    : ANDROID_TOP_APP_BAR;
}

export const TOP_BAR_FADE = {
  colors:
    "not-android:motion-safe:transition-colors not-android:motion-safe:duration-fade android:medium:motion-safe:transition-colors android:medium:motion-safe:duration-fade android:max-medium:motion-navigation:transition-colors android:max-medium:motion-navigation:duration-fast-effects android:max-medium:motion-navigation:ease-effects",
  opacity:
    "not-android:motion-safe:transition-opacity not-android:motion-safe:duration-fade android:medium:motion-safe:transition-opacity android:medium:motion-safe:duration-fade android:max-medium:motion-navigation:transition-opacity android:max-medium:motion-navigation:duration-fast-effects android:max-medium:motion-navigation:ease-effects",
};

export const ANDROID_PINNED_BAR_PLACE =
  "sticky -inset-bs-page-top z-series-bar -ms-page-start -me-page-end -mbs-page-top flex items-center";

export const ANDROID_PINNED_BAR = `${ANDROID_PINNED_BAR_PLACE} ${ANDROID_TOP_APP_BAR}`;

/** Where a row stands that a large title's bar pins under itself: on its own below the bar, or up against it. */
export type PinnedRow = "apart" | "joined";

export const ANDROID_PINNED_HEAD = {
  row: "sticky inset-bs-under-folding-bar z-series-bar -ms-page-start -me-page-end ps-page-start pe-page-end",
  /** What the bar and its row both wear, so they lift as one bar; only the lift fades, since a row leaving a bar still coloured would show the page between them. */
  surface: {
    apart: "bg-background",
    joined: `bg-native-top-bar-scrolled ${TOP_BAR_FADE.colors}`,
  } satisfies Record<PinnedRow, string>,
  clearedBelow: "**:scroll-mbs-(--pinned-head-bottom)",
};

export const IPAD_PINNED_HEAD = {
  ground: "border-be-0 bg-background",
  row: "sticky inset-bs-under-folding-bar z-series-bar -ms-gutter -me-page-end bg-background ps-gutter pe-page-end",
};

const BACK_ICON = {
  android: "arrow-left",
  ios: "chevron-left",
  linux: "chevron-left",
  macos: "chevron-left",
  windows: "chevron-left",
} satisfies Record<Platform, IconName>;

export function backIcon(platform: Platform): IconName {
  return BACK_ICON[platform];
}

export function hasLargeTitle(platform: Platform, width: WidthClass): boolean {
  return isPhone(platform, width) || hasTopTabBar(platform, width);
}

export function foldsBarActionsIntoMore(platform: Platform): boolean {
  return platform === "ios";
}

export interface FoldingBarLook {
  readonly row: string;
  readonly title: string;
}

const CENTRED_TITLE: FoldingBarLook = { row: "", title: "px-sm text-center" };

const FOLDING_BARS = {
  ios: CENTRED_TITLE,
  android: {
    row: "box-content pbs-safe-top pbe-none min-block-native-top-bar pe-xs",
    title: "ps-lg pe-sm text-start",
  },
  linux: CENTRED_TITLE,
  macos: CENTRED_TITLE,
  windows: CENTRED_TITLE,
} satisfies Record<Platform, FoldingBarLook>;

export function foldingBarLook(platform: Platform): FoldingBarLook {
  return FOLDING_BARS[platform];
}
