import type { AndroidListLook } from "./android-list-look.svelte.ts";

export const ROW =
  "flex items-center gap-md px-lg py-md text-start inline-full min-block-touch-target";

export const ANDROID_ROW =
  "flex items-center gap-lg ps-lg pe-xl py-sm text-start text-body";

export function androidRowHeight(
  description: string | undefined,
  phone: AndroidListLook,
): string {
  return phone.isOn && description === undefined
    ? "min-block-native-row"
    : "min-block-native-row-two";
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
