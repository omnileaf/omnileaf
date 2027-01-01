import { WINDOWS_SLIDER_THUMB } from "#lib/components/ui/slider/windows-slider.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

import { floatsReaderBars } from "./reader-bar.ts";
import { usesCommandBar } from "./windows-reader-bar.ts";

export interface ProgressSliderLook {
  readonly root: string;
  readonly track: string;
  readonly fill: string;
  readonly thumb: string;
}

const TODAYS_LOOK: ProgressSliderLook = {
  root: "relative flex-1 rounded-full block-reader-dense has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent desktop:expanded:block-lg",
  track:
    "absolute inset-none my-auto overflow-hidden rounded-full bg-chip block-slider-track",
  fill: "absolute inset-y-none inset-s-none bg-accent reader-progress-fill",
  thumb:
    "absolute inset-y-none reader-progress-thumb my-auto rounded-full border border-accent bg-background shadow-card-rest linux:bg-slider-thumb linux:shadow-switch-knob linux:block-lg linux:[--reader-thumb:var(--spacing-xl)]",
};

const WINDOWS_LOOK: ProgressSliderLook = {
  root: "group/slider relative flex-1 block-native-slider",
  track:
    "absolute inset-none my-auto overflow-hidden rounded-full bg-native-progress-track block-native-slider-track",
  fill: "absolute inset-y-none inset-s-none bg-native-progress-fill reader-progress-fill",
  thumb: `absolute inset-y-none reader-progress-thumb my-auto rounded-full border [--reader-thumb:var(--spacing-native-slider-thumb)] ${WINDOWS_SLIDER_THUMB} group-has-focus-visible/slider:focus-ring group-has-focus-visible/slider:ring-1 group-has-focus-visible/slider:ring-native-focus-ring-inner`,
};

export const ANDROID_PHONE_LOOK: ProgressSliderLook = {
  root: "group/slider reader-slider-root relative flex-1 block-native-slider has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-native-focus-ring",
  track:
    "absolute inset-none my-auto block-native-slider-track before:absolute before:inset-none before:rounded-slider-cap before:bg-native-slider-rest before:content-[''] reader-slider-rest",
  fill: "absolute inset-none rounded-slider-cap bg-native-button-primary reader-slider-fill",
  thumb:
    "absolute inset-y-none block-native-slider rounded-slider-join bg-native-button-primary reader-slider-handle",
};

const IPHONE_LOOK: ProgressSliderLook = {
  root: "relative flex-1 rounded-full block-reader-dense has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
  track:
    "absolute inset-none my-auto overflow-hidden rounded-full bg-native-slider-unread block-native-slider-track",
  fill: "absolute inset-y-none inset-s-none rounded-full bg-accent reader-pill-fill",
  thumb:
    "absolute inset-y-none my-auto rounded-full bg-native-switch-thumb shadow-native-shadow-glass reader-pill-thumb",
};

export function pageSliderLook(
  platform: Platform,
  width: WidthClass,
): ProgressSliderLook {
  if (usesCommandBar(platform)) {
    return WINDOWS_LOOK;
  }
  if (floatsReaderBars(platform)) {
    return IPHONE_LOOK;
  }
  return phoneOf(platform, width) === "android"
    ? ANDROID_PHONE_LOOK
    : TODAYS_LOOK;
}
