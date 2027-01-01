import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

import { floatsReaderBars } from "./reader-bar.ts";
import {
  usesCommandBar,
  WINDOWS_CURRENT_PAGE_INK,
  WINDOWS_OTHER_PAGE_INK,
} from "./windows-reader-bar.ts";

export interface NearbyPagesLook {
  readonly list: string;
  readonly item: string;
  readonly button: string;
  readonly picture: string;
  readonly shownInk: string;
  readonly otherInk: string;
  readonly shownPicture: string;
  readonly otherPicture: string;
}

const TODAYS_LOOK: NearbyPagesLook = {
  list: "gap-reader-filmstrip-gap expanded:gap-reader-filmstrip-gap-wide",
  item: "flex-1 text-reader-thumbnail max-inline-reader-thumbnail-wide min-inline-none",
  button: "gap-xs inline-full",
  picture: "inline-full",
  shownInk: "font-bold text-on-reader",
  otherInk: "font-medium text-reader-muted",
  shownPicture: "outline-2 outline-offset-2 outline-reader-accent",
  otherPicture: "opacity-70",
};

const WINDOWS_LOOK: NearbyPagesLook = {
  ...TODAYS_LOOK,
  shownInk: WINDOWS_CURRENT_PAGE_INK,
  otherInk: WINDOWS_OTHER_PAGE_INK,
};

const ANDROID_PHONE_LOOK: NearbyPagesLook = {
  list: "gap-reader-preview-gap",
  item: "text-native-tab leading-native-tab font-native-tab tracking-native-tab inline-reader-thumbnail-wide",
  button: "gap-reader-preview-gap pbs-xs inline-full",
  picture: "inline-reader-preview-page",
  shownInk: "text-native-button-primary",
  otherInk: "text-muted",
  shownPicture: "outline-3 outline-offset-2 outline-native-button-primary",
  otherPicture: "",
};

const ANDROID_PHONE_SEE_THROUGH_LOOK: NearbyPagesLook = {
  ...ANDROID_PHONE_LOOK,
  shownInk: "text-foreground",
};

const IPHONE_LOOK: NearbyPagesLook = {
  ...TODAYS_LOOK,
  shownInk: "font-bold text-native-on-top-bar",
  otherInk: "font-medium text-native-on-top-bar",
};

export function nearbyPagesLook(
  platform: Platform,
  width: WidthClass,
  barsAreSolid: boolean,
): NearbyPagesLook {
  if (usesCommandBar(platform)) {
    return WINDOWS_LOOK;
  }
  if (floatsReaderBars(platform)) {
    return IPHONE_LOOK;
  }
  if (phoneOf(platform, width) !== "android") {
    return TODAYS_LOOK;
  }
  return barsAreSolid ? ANDROID_PHONE_LOOK : ANDROID_PHONE_SEE_THROUGH_LOOK;
}
