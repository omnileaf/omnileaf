import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

export type PageStage = "full" | "short" | "tight";

export interface JumpTriggerLook {
  readonly button: string;
  readonly series: string;
  readonly book: string;
  readonly named: string;
  readonly bookName: string;
  readonly page: string;
  readonly chevron: string;
  readonly hasKitChevron: boolean;
  readonly nameFloor: string;
  /** Whether a cut name keeps the whole page beside it for as long as the name holds its floor. */
  readonly keepsWholePage: boolean;
}

const IOS_LOOK: JumpTriggerLook = {
  button:
    "flex flex-1 flex-col items-center justify-center rounded-full text-center text-native-on-top-bar transition-control min-block-native-target min-inline-none focus-visible:focus-ring active:opacity-50",
  series: "truncate text-small font-semibold max-inline-full",
  book: "relative flex items-center justify-center overflow-hidden text-caption font-medium text-muted inline-full",
  named: "flex items-center gap-2xs min-inline-none",
  bookName: "truncate",
  page: "truncate ps-2xs shrink-0 max-inline-full",
  chevron: "shrink-0",
  hasKitChevron: false,
  nameFloor: "inline-reader-name-floor",
  keepsWholePage: true,
};

const ANDROID_PHONE_LOOK: JumpTriggerLook = {
  button:
    "relative -ms-sm -me-xs flex flex-1 flex-col justify-center rounded-small-control px-sm text-start text-foreground transition-control min-block-touch-target min-inline-none focus-visible:focus-ring after:pointer-events-none after:absolute after:inset-none after:rounded-small-control after:bg-current after:opacity-0 after:transition-control hover:after:opacity-8 active:after:opacity-12",
  series:
    "truncate text-native-bar-title leading-native-bar-title font-native-bar-title tracking-native-bar-title max-inline-full",
  book: "relative flex items-center overflow-hidden text-native-tab leading-native-tab font-native-tab tracking-native-tab text-muted max-inline-full",
  named: "flex items-center gap-2xs min-inline-none",
  bookName: "truncate text-foreground",
  page: "truncate ps-2xs shrink-0 max-inline-full",
  chevron: "block-lg inline-lg shrink-0",
  hasKitChevron: true,
  nameFloor: "inline-xl",
  keepsWholePage: false,
};

export function jumpTriggerLook(
  platform: Platform,
  width: WidthClass,
): JumpTriggerLook {
  return phoneOf(platform, width) === "android" ? ANDROID_PHONE_LOOK : IOS_LOOK;
}
