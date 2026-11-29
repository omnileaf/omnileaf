import type { AndroidListLook } from "./android-list-look.svelte.ts";

export const ROW =
  "flex items-center gap-md px-lg py-md text-start inline-full min-block-touch-target";

export const ANDROID_ROW = "flex gap-lg ps-lg pe-xl text-start text-body";

export interface AndroidRowWords {
  readonly description: string | undefined;
  readonly isWrapped: boolean;
}

export function androidRowHeight(
  { description, isWrapped }: AndroidRowWords,
  phone: AndroidListLook,
): string {
  if (phone.isOn && isWrapped) {
    return "items-start py-md min-block-native-row-two";
  }
  return phone.isOn && description === undefined
    ? "items-center py-sm min-block-native-row"
    : "items-center py-sm min-block-native-row-two";
}

export const TINTED = "hover:tint-hover active:tint-pressed";

export const DISABLED_ROW = "opacity-38";

export const SETTING_CARD =
  "rounded-card border border-border bg-card p-list-row";

export const SWITCH_CARD = `flex flex-col gap-sm ${SETTING_CARD}`;

export const CARD_SWITCH = "-mx-list-row inline-auto";

export const ANDROID_SWITCH_CARD =
  "overflow-hidden rounded-android-xl bg-android-container-highest";

export const ANDROID_CARD_SWITCH = "min-block-native-row";
