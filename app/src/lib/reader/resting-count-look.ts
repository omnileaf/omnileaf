import { cn } from "#lib/components/cn.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

import { floatsReaderBars, READER_CAPSULE } from "./reader-bar.ts";

export type RestingCountWording = "position" | "bookAndPage";

export type CountedView = "pages" | "strip";

export interface RestingCountLook {
  readonly place: string;
  readonly pill: string;
  readonly wording: RestingCountWording;
  readonly hidesUnderNote: boolean;
}

const TODAYS_PILL =
  "rounded-full px-sm py-2xs text-caption font-semibold tabular-nums";

const ANDROID_PILL =
  "rounded-full px-md py-xs text-native-tab leading-native-tab font-native-tab tracking-native-tab whitespace-nowrap tabular-nums";

const ANDROID_RAISED_PILL = cn(
  ANDROID_PILL,
  "bg-native-top-bar-scrolled text-foreground shadow-android-level-2",
);

const TODAYS_ZOOM_PILL =
  "rounded-shadcn-control bg-chip px-md py-2xs text-caption font-medium text-foreground tabular-nums";

const TODAYS_LOOK: RestingCountLook = {
  place: "inset-be-reader-bar-bottom",
  pill: cn(TODAYS_PILL, "bg-reader-glass text-reader-muted"),
  wording: "position",
  hidesUnderNote: false,
};

const FLOATING_LOOK: RestingCountLook = {
  ...TODAYS_LOOK,
  pill: cn(TODAYS_PILL, READER_CAPSULE, "px-md"),
  hidesUnderNote: true,
};

const IPHONE_ZOOM_PILL = cn(
  TODAYS_PILL,
  "mx-md bg-native-menu px-md text-center text-foreground shadow-native-shadow-glass backdrop-blur-native-glass",
);

const ANDROID_PAGED_LOOK: RestingCountLook = {
  place: "inset-be-reader-count-bottom",
  pill: ANDROID_RAISED_PILL,
  wording: "position",
  hidesUnderNote: false,
};

const ANDROID_STRIP_LOOK: RestingCountLook = {
  place: "inset-be-reader-strip-count-bottom px-lg",
  pill: cn(
    ANDROID_PILL,
    "flex max-inline-full bg-native-notice text-native-on-notice",
  ),
  wording: "bookAndPage",
  hidesUnderNote: true,
};

export function restingCountLook(
  platform: Platform,
  width: WidthClass,
  view: CountedView,
): RestingCountLook {
  if (phoneOf(platform, width) === "android") {
    return view === "strip" ? ANDROID_STRIP_LOOK : ANDROID_PAGED_LOOK;
  }
  return floatsReaderBars(platform, width) ? FLOATING_LOOK : TODAYS_LOOK;
}

export function zoomPillLook(platform: Platform, width: WidthClass): string {
  if (phoneOf(platform, width) === "android") {
    return ANDROID_RAISED_PILL;
  }
  return floatsReaderBars(platform, width)
    ? IPHONE_ZOOM_PILL
    : TODAYS_ZOOM_PILL;
}
