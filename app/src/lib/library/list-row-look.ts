import {
  IOS_ROW_SUBTITLE_TYPE,
  IOS_ROW_TITLE_TYPE,
  ROW_SUBTITLE_MUTED_TYPE,
  ROW_TITLE_TYPE,
} from "#lib/components/ui/item/looks.ts";
import { RIPPLE_ROW } from "#lib/components/ui/ripple/press-ripple.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { type PhonePlatform, phoneOf } from "#lib/page/platform.ts";

import type { ContinueLook } from "./continue-look";
import { ANDROID_LANGUAGE_TAG } from "./cover-tile";

export interface ListRowLook {
  readonly row: string;
  readonly cover: string;
  readonly downloaded: string;
  readonly downloadedIcon: string;
  readonly link: string;
  readonly title: string;
  readonly meta: string;
  readonly unread: string;
  readonly text: string;
  readonly progress: string;
  readonly language: string;
  readonly continueButton: string;
  readonly continueLook: ContinueLook;
  readonly continueMark: string;
}

const LINK =
  "flex flex-1 items-center gap-md py-list-row-block min-inline-none wrap-normal";

const COVER = "rounded-list-cover inline-list-cover";

const DOWNLOADED = "inset-e-xs inset-bs-xs";

const UNREAD = "px-sm py-2xs text-caption";

const CONTINUE_BUTTON =
  "shrink-0 bg-transparent text-foreground shadow-none hover:bg-hover";

const TODAY: ListRowLook = {
  row: "flex items-center gap-xs border-be border-border",
  cover: COVER,
  downloaded: DOWNLOADED,
  downloadedIcon: "",
  link: `${LINK} rounded-control`,
  title: `line-clamp-2 font-medium wrap-break-word ${IOS_ROW_TITLE_TYPE}`,
  meta: `text-detail text-muted ${IOS_ROW_SUBTITLE_TYPE}`,
  unread: UNREAD,
  text: "flex flex-col gap-xs min-inline-none",
  progress: "block-xs inline-list-progress",
  language: "bg-chip",
  continueButton: CONTINUE_BUTTON,
  continueLook: "disc",
  continueMark: "",
};

const IPAD: ListRowLook = {
  ...TODAY,
  downloaded: `${DOWNLOADED} bg-native-cover-badge text-native-on-cover-badge backdrop-blur-ios`,
};

const PHONE: ListRowLook = {
  row: "relative flex items-center gap-xs after:absolute after:inset-e-none after:inset-be-none after:inset-s-[calc(var(--spacing-native-list-cover)+var(--spacing-md))] after:bg-native-row-rule after:block-native-hairline",
  cover: COVER,
  downloaded: DOWNLOADED,
  downloadedIcon: "",
  link: `${LINK} transition-control active:bg-native-row-selected active:[--secondary-text:var(--native-color-on-row-selected-muted)]`,
  title: `line-clamp-2 wrap-break-word ${ROW_TITLE_TYPE}`,
  meta: ROW_SUBTITLE_MUTED_TYPE,
  unread: UNREAD,
  text: TODAY.text,
  progress: TODAY.progress,
  language: TODAY.language,
  continueButton: CONTINUE_BUTTON,
  continueLook: "disc",
  continueMark: "",
};

const NATIVE_LIST_COVER =
  "rounded-list-cover box-border! inline-native-list-cover";

export const ANDROID_LIST_COVER = `${NATIVE_LIST_COVER} border-0!`;

const ANDROID_PHONE: ListRowLook = {
  ...PHONE,
  row: "flex items-center gap-lg -ms-page-start -me-page-end has-[[role=progressbar]]:items-start",
  link: `${RIPPLE_ROW} flex flex-1 items-center gap-native-row-gap rounded-none py-native-row-block ps-native-row-start pe-native-row-end min-inline-none min-block-native-row-two wrap-normal transition-control not-last:pe-sm active:bg-native-row-pressed not-data-press-ended:active:[--secondary-text:var(--native-color-on-row-selected-muted)] aria-checked:bg-native-cover-accent/20 has-[[role=progressbar]]:items-start has-[[role=progressbar]]:py-md has-[[role=progressbar]]:min-block-list-row-progress`,
  text: "flex flex-col min-inline-none",
  progress: "mbs-sm block-xs inline-list-progress-wide",
  language: `bg-chip ${ANDROID_LANGUAGE_TAG}`,
  continueButton: "shrink-0 me-md",
  continueLook: "icon",
  continueMark: "ms-none block-continue-mark inline-continue-mark",
  cover: ANDROID_LIST_COVER,
  downloaded:
    "-inset-e-[0.375rem] -inset-bs-xs block-android-row-downloaded-mark inline-android-row-downloaded-mark",
  downloadedIcon: "block-md inline-md",
  unread:
    "px-sm py-xs text-native-tab/native-tab font-native-tab tracking-native-tab bg-native-cover-badge text-native-on-cover-badge",
};

const IOS_PHONE: ListRowLook = {
  ...PHONE,
  cover: NATIVE_LIST_COVER,
  progress: "mbs-sm block-xs inline-list-progress-ios",
  continueButton: "shrink-0",
  continueLook: "grey",
};

const PHONE_ROWS = {
  android: ANDROID_PHONE,
  ios: IOS_PHONE,
} satisfies Record<PhonePlatform, ListRowLook>;

export function listRowLook(
  platform: Platform,
  width: WidthClass,
): ListRowLook {
  const phone = phoneOf(platform, width);
  if (phone !== undefined) {
    return PHONE_ROWS[phone];
  }
  return platform === "ios" ? IPAD : TODAY;
}
