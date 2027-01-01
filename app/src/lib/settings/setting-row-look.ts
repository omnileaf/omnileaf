import { RIPPLE } from "#lib/components/ui/ripple/press-ripple.ts";

import { IOS_ROW, IOS_WRAPPING_ROW } from "./ios-group-look.ts";

export const ROW = `flex items-center gap-md px-lg py-md text-start inline-full min-block-touch-target linux:py-setting-grid-pad linux:min-block-setting-grid-row ${IOS_ROW} ${IOS_WRAPPING_ROW}`;

export const ANDROID_ROW =
  "flex flex-wrap gap-x-lg gap-y-sm ps-lg pe-xl text-start text-body";

export const THREE_LINES = 3;

export interface AndroidRowWords {
  readonly description: string | undefined;
  readonly lineCount: number;
}

export function androidRowHeight({
  description,
  lineCount,
}: AndroidRowWords): string {
  if (lineCount >= THREE_LINES) {
    return "items-start py-md min-block-native-row-two";
  }
  return description === undefined
    ? "items-center py-sm min-block-native-row"
    : "items-center py-sm min-block-native-row-two";
}

export const TINTED = `hover:tint-hover active:tint-pressed ${RIPPLE}`;

export const DISABLED_ROW = "opacity-38 android:opacity-30";

export const DISABLED_ICON = "opacity-38";

export const SETTING_CARD =
  "rounded-card border border-border bg-card p-list-row linux:border-0 linux:shadow-card-rest";

export const SWITCH_CARD = `flex flex-col gap-sm ${SETTING_CARD}`;

export const CARD_SWITCH = "-mx-list-row inline-auto";

export const ANDROID_SWITCH_CARD =
  "overflow-hidden rounded-android-xl bg-android-container-highest";

export const ANDROID_CARD_SWITCH = "min-block-native-row";
