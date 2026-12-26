import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

export interface ReaderPanelLook {
  readonly rowGap: string;
  readonly timeLeft: string;
  readonly timeInk: string;
  readonly timeIconSize: number;
  readonly keepsTimeLeftOverPreviews: boolean;
  readonly isNamed: boolean;
}

const TODAYS_LOOK: ReaderPanelLook = {
  rowGap: "gap-sm",
  timeLeft: "text-caption",
  timeInk: "text-reader-muted",
  timeIconSize: 14,
  keepsTimeLeftOverPreviews: true,
  isNamed: false,
};

const ANDROID_PHONE_LOOK: ReaderPanelLook = {
  rowGap: "gap-xs",
  timeLeft:
    "text-native-tab leading-native-tab font-native-tab tracking-native-tab",
  timeInk: "text-muted",
  timeIconSize: 16,
  keepsTimeLeftOverPreviews: false,
  isNamed: true,
};

export function readerPanelLook(
  platform: Platform,
  width: WidthClass,
): ReaderPanelLook {
  return phoneOf(platform, width) === "android"
    ? ANDROID_PHONE_LOOK
    : TODAYS_LOOK;
}
