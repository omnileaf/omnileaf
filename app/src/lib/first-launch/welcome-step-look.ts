import {
  IOS_ROW_SUBTITLE_TYPE,
  IOS_ROW_TITLE_TYPE,
  ROW_SUBTITLE_TYPE,
  ROW_TITLE_TYPE,
} from "#lib/components/ui/item/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

export interface WelcomeStepLook {
  readonly badge: string;
  readonly appIcon: string;
  readonly isAppIconRound: boolean;
  readonly promises: string;
  readonly promise: string;
  readonly marker: string;
  readonly title: string;
  readonly detail: string;
  readonly usesMaterialIcons: boolean;
}

const WINDOWS_LOOK: WelcomeStepLook = {
  badge: "",
  appIcon: "block-setup-app-icon inline-setup-app-icon",
  isAppIconRound: false,
  promises: "mbs-sm gap-lg pbs-md",
  promise: "items-start gap-promise-gap",
  marker: "items-center text-windows-accent",
  title: "text-label leading-setup-body font-semibold",
  detail: "text-footnote",
  usesMaterialIcons: false,
};

const ANDROID_LOOK: WelcomeStepLook = {
  badge: "",
  appIcon: "block-first-launch-app-icon inline-first-launch-app-icon",
  isAppIconRound: true,
  promises: "-mx-lg",
  promise: "items-center gap-lg px-lg py-md min-block-native-row-two",
  marker: "list-row-lead items-start text-muted",
  title: ROW_TITLE_TYPE,
  detail: ROW_SUBTITLE_TYPE,
  usesMaterialIcons: true,
};

const TILE_LOOK: WelcomeStepLook = {
  badge: "pbs-xl",
  appIcon: "block-app-icon inline-app-icon",
  isAppIconRound: false,
  promises: "mbs-sm gap-promise-gap",
  promise: "items-center gap-promise-gap",
  marker:
    "items-center rounded-control bg-step-tint text-accent block-promise-tile inline-promise-tile",
  title: `font-semibold ${IOS_ROW_TITLE_TYPE}`,
  detail: `text-footnote ${IOS_ROW_SUBTITLE_TYPE}`,
  usesMaterialIcons: false,
};

const IOS_MARKER =
  "items-center text-accent min-block-lh inline-promise-lead *:block-promise-icon *:inline-promise-icon";

const IPAD_LOOK: WelcomeStepLook = {
  ...TILE_LOOK,
  promise: "items-start gap-list-row",
  marker: `${IOS_MARKER} ${IOS_ROW_TITLE_TYPE}`,
};

const WELCOME_STEP_LOOKS = {
  android: ANDROID_LOOK,
  ios: IPAD_LOOK,
  linux: TILE_LOOK,
  macos: TILE_LOOK,
  windows: WINDOWS_LOOK,
} satisfies Record<Platform, WelcomeStepLook>;

const IOS_PHONE_LOOK: WelcomeStepLook = {
  badge: "",
  appIcon:
    "block-first-launch-app-icon-phone inline-first-launch-app-icon-phone",
  isAppIconRound: false,
  promises: "mbs-md gap-promise-gap-phone px-lg",
  promise: "items-start gap-list-row",
  marker: `${IOS_MARKER} ${ROW_TITLE_TYPE}`,
  title: `${ROW_TITLE_TYPE} font-semibold`,
  detail: ROW_SUBTITLE_TYPE,
  usesMaterialIcons: false,
};

export function welcomeStepLook(
  platform: Platform,
  width: WidthClass,
): WelcomeStepLook {
  return phoneOf(platform, width) === "ios"
    ? IOS_PHONE_LOOK
    : WELCOME_STEP_LOOKS[platform];
}
