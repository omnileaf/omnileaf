import { variantClasses } from "#lib/components/ui/button/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { hasTopTabBar, isPhone } from "#lib/page/platform.ts";
import { NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";

export const SERIES_CHIP =
  "shrink-0 border border-border bg-card text-foreground shadow-raised block-touch-target inline-touch-target linux:border-button-outline-edge linux:shadow-none";

const WINDOWS_BAR_BUTTON = variantClasses("plain", "regular", true, "windows");

const ANDROID_BAND_CHIP =
  "android:bg-native-button-secondary android:text-native-on-button-secondary";

export type BarPlacement = "band" | "folded";

type AndroidChips = Record<BarPlacement, string>;

const PRESS_SHAPE =
  "transition-shape not-disabled:[&:is(:active,[data-held-press],[aria-expanded=true])]:rounded-android-sm";

export const ANDROID_TOP_BAR_PRESS = {
  band: `${PRESS_SHAPE} not-disabled:[&:is(:active,[data-held-press],[aria-expanded=true])]:tint-native-button-secondary-pressed`,
  folded: `${PRESS_SHAPE} not-disabled:[&:is(:active,[data-held-press],[aria-expanded=true])]:tint-native-icon-button-plain-pressed`,
} satisfies AndroidChips;

const ANDROID_BACK_CHIP = {
  band: ANDROID_BAND_CHIP,
  folded: "android:text-native-on-top-bar",
} satisfies AndroidChips;

const ANDROID_MENU_CHIP = {
  band: ANDROID_BAND_CHIP,
  folded: "",
} satisfies AndroidChips;

export function barChip(platform: Platform, width: WidthClass): string {
  if (platform === "windows") {
    return WINDOWS_BAR_BUTTON;
  }
  if (!isPhone(platform, width) && !hasTopTabBar(platform, width)) {
    return SERIES_CHIP;
  }
  return NATIVE_TOP_BAR.barButton;
}

function placedChip(
  platform: Platform,
  width: WidthClass,
  android: string,
): string {
  return platform === "android"
    ? `${NATIVE_TOP_BAR.barButton} ${android}`
    : barChip(platform, width);
}

export function backChip(
  platform: Platform,
  width: WidthClass,
  placement: BarPlacement,
): string {
  return placedChip(platform, width, ANDROID_BACK_CHIP[placement]);
}

export function menuChip(
  platform: Platform,
  width: WidthClass,
  placement: BarPlacement,
): string {
  return placedChip(platform, width, ANDROID_MENU_CHIP[placement]);
}
