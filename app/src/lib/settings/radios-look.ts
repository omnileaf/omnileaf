import {
  IOS_ROW_SUBTITLE_TYPE,
  IOS_ROW_TITLE_TYPE,
  ROW_SUBTITLE_TYPE,
  ROW_TITLE_TYPE,
} from "#lib/components/ui/item/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

import { FLUSH_HEADING, FLUSH_LIST } from "./android-flush-look.ts";
import { LIST_HEADING } from "./grouped-rows-look.ts";
import {
  LINUX_GROUP_HEADING,
  LINUX_SETTING_LINE,
  LINUX_SETTING_NAME,
  SWITCH_CARD,
} from "./setting-row-look.ts";

export interface RadiosLook {
  readonly section: string;
  readonly heading: string;
  readonly group: string;
  readonly row: string;
  readonly mark: string;
  readonly markOn: string;
  readonly markOff: string;
  readonly dot: string;
  readonly words: string;
  readonly label: string;
  readonly hint: string;
}

const ACCENT_DOT =
  "rounded-full bg-accent block-radio-dot inline-radio-dot android:bg-native-button-primary linux:bg-on-accent";

const TODAYS_LOOK: RadiosLook = {
  section: SWITCH_CARD,
  heading: `font-semibold ${LINUX_GROUP_HEADING}`,
  group: "flex flex-col divide-y divide-border",
  row: "flex items-start gap-md rounded-control py-sm text-start transition-control inline-full hover:tint-hover focus-visible:outline-offset-2 active:tint-pressed linux:rounded-none linux:py-setting-grid-pad touch:min-block-touch-target",
  mark: "mbs-2xs flex shrink-0 items-center justify-center rounded-full border block-radio inline-radio android:border-2",
  markOn: "border-radio-edge-on linux:bg-accent",
  markOff: "border-control-edge linux:bg-checkbox-off",
  dot: ACCENT_DOT,
  words: "flex flex-col gap-2xs linux:gap-xs",
  label: `font-medium ${LINUX_SETTING_NAME} ${IOS_ROW_TITLE_TYPE}`,
  hint: `text-footnote text-muted ${LINUX_SETTING_LINE} ${IOS_ROW_SUBTITLE_TYPE}`,
};

const ANDROID_PHONE_LOOK: RadiosLook = {
  section: FLUSH_LIST,
  heading: FLUSH_HEADING,
  group: "flex flex-col",
  row: `flex items-center gap-lg py-xs ps-lg pe-xl text-start ${ROW_TITLE_TYPE} transition-control inline-full hover:tint-hover focus-visible:outline-offset-2 active:tint-pressed min-block-touch-target`,
  mark: "flex shrink-0 items-center justify-center rounded-full border-2 block-radio inline-radio",
  markOn: "border-radio-edge-on",
  markOff: "border-control-edge android:border-muted",
  dot: ACCENT_DOT,
  words: "flex flex-col break-words min-inline-none",
  label: "tracking-native-row-title",
  hint: `text-muted ${ROW_SUBTITLE_TYPE}`,
};

const MACOS_RADIOS_LOOK: RadiosLook = {
  section: "flex flex-col gap-xs",
  heading: LIST_HEADING,
  group:
    "flex flex-col items-start gap-native-radio-stack rounded-native-group bg-native-group px-native-group-inset py-md",
  row: "group flex items-start gap-native-radio-words-gap text-start text-native-button/native-button font-native-button focus-visible:outline-0",
  mark: "flex shrink-0 items-center justify-center rounded-full block-radio inline-radio group-focus-visible:outline-(length:--spacing-native-radio-focus-ring) group-focus-visible:outline-native-focus-ring",
  markOn:
    "bg-accent group-active:shadow-native-radio-pressed-on inactive:bg-native-check-inactive-fill",
  markOff:
    "bg-native-radio-field shadow-native-radio-rim group-active:bg-native-control-fill-pressed",
  dot: "rounded-full bg-on-accent block-native-radio-dot inline-native-radio-dot inactive:bg-native-on-check-inactive",
  words: "flex flex-col",
  label: "",
  hint: "text-native-list-sub/native-list-sub font-regular tracking-native-list-sub text-muted",
};

export function radiosLook(isAndroidPhone: boolean): RadiosLook {
  return isAndroidPhone ? ANDROID_PHONE_LOOK : TODAYS_LOOK;
}

export function radiosLookFor(
  platform: Platform,
  isAndroidPhone: boolean,
): RadiosLook {
  return platform === "macos" ? MACOS_RADIOS_LOOK : radiosLook(isAndroidPhone);
}
