import type { Platform } from "#lib/ipc/bindings.ts";

import { READER_CAPSULE } from "./reader-bar.ts";

export interface StripScrubberLook {
  readonly root: string;
  readonly atPageEnd: string;
  readonly besidePanel: string;
  readonly track: string;
  readonly range: string;
  readonly rest: string;
  readonly handle: string;
  readonly count: string;
}

const ANDROID_LOOK: StripScrubberLook = {
  root: "group/scrubber absolute z-1 touch-none rounded-full bg-native-top-bar-scrolled inline-touch-target reader-scrubber-frame",
  atPageEnd: "inset-e-sm me-safe-end",
  besidePanel: "inset-e-reader-side-panel me-sm",
  track:
    "absolute inset-x-none inset-y-lg reader-scrubber-track has-focus-visible:focus-ring",
  range:
    "absolute inset-x-none inset-bs-none mx-auto rounded-t-slider-cap rounded-b-slider-join bg-native-button-primary inline-native-slider-track reader-scrubber-range",
  rest: "absolute inset-x-none inset-be-none mx-auto rounded-t-slider-join rounded-b-slider-cap bg-native-slider-rest inline-native-slider-track reader-scrubber-rest",
  handle:
    "absolute inset-x-none inset-bs-(--handle) mx-auto -translate-y-1/2 rounded-slider-join bg-native-button-primary outline-none inline-native-slider block-native-slider-thumb data-active:block-2xs",
  count:
    "absolute inset-bs-(--handle) inset-e-full me-sm -translate-y-1/2 rounded-full bg-native-notice px-md py-xs text-native-tab leading-native-tab font-native-tab tracking-native-tab whitespace-nowrap text-native-on-notice tabular-nums",
};

const IPHONE_TRACK =
  "absolute inset-x-none mx-auto rounded-full inline-native-slider-track";

const IPHONE_LOOK: StripScrubberLook = {
  root: `group/scrubber absolute z-1 touch-none ${READER_CAPSULE} inset-bs-[calc(var(--spacing-reader-bar-top)+var(--spacing-native-target)+var(--spacing-lg))] inset-be-[calc(var(--reader-toast-room)+var(--spacing-lg))] inline-native-target`,
  atPageEnd: "inset-e-lg me-safe-end",
  besidePanel: "inset-e-reader-side-panel me-lg",
  track:
    "absolute isolate inset-x-none inset-y-xl reader-scrubber-track rounded-full has-focus-visible:focus-ring",
  range: `${IPHONE_TRACK} inset-bs-none inset-be-[calc(100%-var(--handle))] z-1 bg-accent`,
  rest: `${IPHONE_TRACK} inset-y-none bg-native-button-secondary`,
  handle:
    "absolute inset-x-none inset-bs-(--handle) z-1 mx-auto -translate-y-1/2 rounded-full bg-native-switch-thumb shadow-native-shadow-glass outline-none inline-native-slider-thumb-block block-native-slider-thumb",
  count: `absolute inset-bs-(--handle) inset-e-full me-sm -translate-y-1/2 whitespace-nowrap tabular-nums ${READER_CAPSULE} px-md py-2xs text-caption font-semibold`,
};

export function stripScrubberLook(platform: Platform): StripScrubberLook {
  return platform === "ios" ? IPHONE_LOOK : ANDROID_LOOK;
}
