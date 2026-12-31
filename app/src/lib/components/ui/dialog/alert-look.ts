import type { ComponentProps } from "svelte";

import type Button from "#lib/components/ui/button/button.svelte";
import type { Platform } from "#lib/ipc/bindings.ts";

export type AlertAction = "cancel" | "confirm";

export type AlertTone = "danger" | "accent";

const CANCEL_FIRST: readonly AlertAction[] = ["cancel", "confirm"];

const CANCEL_BY_DEFAULT: Readonly<Record<AlertTone, AlertAction>> = {
  danger: "cancel",
  accent: "cancel",
};

export type AlertButton = Pick<
  ComponentProps<typeof Button>,
  "look" | "variant"
>;

export interface AlertLook {
  readonly scrim: string;
  readonly surface: string;
  readonly header: string;
  readonly showsAppIcon: boolean;
  readonly badge: string;
  readonly title: string;
  readonly body: string;
  readonly description: string;
  readonly actions: string;
  readonly cancel: string;
  readonly confirm: string;
  /** What the button that confirms adds while it says what runs beside a spinner. */
  readonly busyConfirm: string;
  readonly buttons: Readonly<Record<AlertAction, AlertButton>>;
  readonly actionOrder: readonly AlertAction[];
  readonly defaultAction: Readonly<Record<AlertTone, AlertAction>>;
}

export const ACCENT_CONFIRM_FILL =
  "bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-pressed";

export const CONTENT_DIALOG_PANEL =
  "inset-none m-auto flex flex-col gap-lg overflow-hidden rounded-panel border border-dialog-edge bg-dialog px-sheet-inline py-sheet-inline text-foreground fade-motion dialog-drop shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit";

export const ANDROID_DIALOG_TITLE =
  "text-native-large-title/native-large-title font-native-large-title tracking-native-large-title";

/** A dialog that fills an Android phone's screen as a page of its own, under a `DialogPageBar`. */
export const CONTENT_DIALOG_PAGE =
  "inset-none flex flex-col overflow-y-auto bg-background ps-safe-start pe-safe-end text-foreground fade-motion block-dvh inline-full";

export const TODAYS_ALERT_LOOK: AlertLook = {
  scrim: "",
  surface: "",
  header: "",
  showsAppIcon: false,
  badge: "",
  title: "",
  body: "",
  description: "",
  actions: "",
  cancel: "",
  confirm: "",
  busyConfirm: "",
  buttons: {
    cancel: { look: "confirm-cancel" },
    confirm: { look: "confirm-danger" },
  },
  actionOrder: CANCEL_FIRST,
  defaultAction: CANCEL_BY_DEFAULT,
};

const IOS_ACTION =
  "ios:max-medium:rounded-full max-medium:bg-native-button-secondary max-medium:text-native-row-title max-medium:font-semibold max-medium:min-block-native-dialog-button max-medium:hover:bg-native-button-secondary max-medium:active:bg-native-button-secondary max-medium:active:tint-native-button-secondary-pressed";

const IOS_LOOK: AlertLook = {
  ...TODAYS_ALERT_LOOK,
  scrim: "max-medium:bg-native-scrim",
  surface:
    "max-medium:inline-native-dialog max-medium:gap-none max-medium:border-none max-medium:p-lg max-medium:rounded-native-dialog max-medium:bg-native-dialog max-medium:backdrop-blur-glass max-medium:backdrop-saturate-180",
  badge: "max-medium:hidden",
  title:
    "max-medium:pbs-sm max-medium:px-native-dialog-text-inline max-medium:text-native-row-title max-medium:font-semibold",
  body: "max-medium:gap-none",
  description:
    "max-medium:pbs-native-dialog-text-gap max-medium:px-native-dialog-text-inline",
  actions: "max-medium:mbs-xl",
  cancel: `${IOS_ACTION} max-medium:text-foreground`,
  confirm: `${IOS_ACTION} max-medium:text-danger`,
  actionOrder: CANCEL_FIRST,
  defaultAction: CANCEL_BY_DEFAULT,
};

const IOS_ROW_TEXT =
  "max-medium:text-native-row-title/native-row-title max-medium:tracking-native-row-title";

const IOS_ACTION_SHEET_ACTION = `${IOS_ACTION} ${IOS_ROW_TEXT} max-medium:px-lg max-medium:font-native-action-sheet-action`;

const IOS_ACTION_SHEET_LOOK: AlertLook = {
  ...TODAYS_ALERT_LOOK,
  scrim: IOS_LOOK.scrim,
  surface:
    "max-medium:inline-native-action-sheet max-medium:max-inline-full max-medium:mbe-native-action-sheet-bottom max-medium:gap-none max-medium:border-none max-medium:p-native-action-sheet-inset max-medium:rounded-native-dialog max-medium:bg-native-dialog max-medium:backdrop-blur-glass max-medium:backdrop-saturate-180",
  badge: IOS_LOOK.badge,
  title: `${IOS_ROW_TEXT} max-medium:pbs-sm max-medium:px-sm max-medium:font-semibold`,
  body: IOS_LOOK.body,
  description: `${IOS_ROW_TEXT} max-medium:pbs-native-dialog-text-gap max-medium:px-sm`,
  actions: "max-medium:mbs-xl max-medium:flex max-medium:flex-col",
  cancel: `${IOS_ACTION_SHEET_ACTION} max-medium:mbs-sm max-medium:text-foreground medium:order-first`,
  confirm: `${IOS_ACTION_SHEET_ACTION} max-medium:text-native-on-button-destructive`,
  actionOrder: ["confirm", "cancel"],
  defaultAction: CANCEL_BY_DEFAULT,
};

/** WinUI guidance makes the safe button a ContentDialog's DefaultButton when its action destroys something. */
const WINDOWS_DEFAULT_BUTTON: Readonly<Record<AlertTone, AlertAction>> = {
  danger: "cancel",
  accent: "confirm",
};

const WINDOWS_LOOK: AlertLook = {
  ...TODAYS_ALERT_LOOK,
  scrim: "bg-native-scrim",
  surface:
    "gap-md rounded-native-dialog border-native-dialog-edge bg-native-dialog bg-linear-to-b from-native-dialog-layer to-native-dialog-layer p-xl inline-native-dialog shadow-native-dialog-lift",
  badge: "hidden",
  title: "text-title font-semibold max-medium:text-title",
  body: "-mx-xl -mbe-xl gap-md px-xl pbe-none",
  description: "",
  actions:
    "-mx-xl mbs-md gap-sm border-bs border-native-dialog-band-edge bg-native-dialog p-xl",
  cancel: "",
  confirm:
    "bg-native-button-primary text-native-on-button-primary aria-disabled:border-transparent aria-disabled:bg-native-button-primary-disabled aria-disabled:text-native-on-button-primary-disabled",
  actionOrder: ["confirm", "cancel"],
  defaultAction: WINDOWS_DEFAULT_BUTTON,
};

/** On an Android phone, buttons that do not fit side by side stack with the last one, which confirms, on top. */
export const STACKS_CONFIRM_ON_TOP = "android:max-medium:flex-wrap-reverse";

const ANDROID_TEXT_BUTTON =
  "max-medium:shrink-0 max-medium:bg-transparent max-medium:px-md max-medium:text-native-button/native-button max-medium:font-native-button max-medium:tracking-native-button max-medium:text-native-on-button-plain max-medium:wrap-anywhere max-medium:whitespace-normal max-medium:shadow-none max-medium:min-block-native-button max-medium:max-inline-full max-medium:native-target max-medium:hover:bg-native-button-plain-hover max-medium:active:bg-native-button-plain-pressed";

const ANDROID_LOOK: AlertLook = {
  ...TODAYS_ALERT_LOOK,
  scrim:
    "max-medium:bg-native-scrim max-medium:motion-sheets:duration-flyout max-medium:motion-sheets:ease-emphasized-decelerate max-medium:motion-sheets:closed:duration-surface-close max-medium:motion-sheets:closed:ease-emphasized-accelerate max-medium:fade-when-reduced",
  surface:
    "max-medium:fade-when-reduced max-medium:gap-none max-medium:rounded-native-dialog max-medium:border-none max-medium:p-xl max-medium:inline-max max-medium:min-inline-android-dialog max-medium:max-inline-android-dialog-limit",
  badge: "max-medium:hidden",
  title:
    "max-medium:pbe-lg max-medium:wrap-anywhere max-medium:text-native-large-title/native-large-title max-medium:font-native-large-title max-medium:tracking-native-large-title",
  body: "-mx-md px-md max-medium:gap-xl",
  description: "max-medium:text-muted max-medium:text-native-row-subtitle",
  actions:
    "max-medium:mbs-none max-medium:flex max-medium:flex-wrap-reverse max-medium:justify-end max-medium:gap-sm",
  cancel: ANDROID_TEXT_BUTTON,
  confirm: ANDROID_TEXT_BUTTON,
  busyConfirm:
    "flex-wrap medium:py-xs medium:wrap-normal max-medium:wrap-normal",
  actionOrder: CANCEL_FIRST,
  defaultAction: CANCEL_BY_DEFAULT,
};

const ANDROID_ICON_DIALOG_LOOK: AlertLook = {
  ...ANDROID_LOOK,
  header: "max-medium:flex-col max-medium:gap-lg",
  badge:
    "max-medium:bg-transparent max-medium:text-native-secondary max-medium:block-native-icon max-medium:inline-native-icon max-medium:[&>:is(svg,[data-icon])]:block-native-icon max-medium:[&>:is(svg,[data-icon])]:inline-native-icon",
  title: `${ANDROID_LOOK.title} max-medium:text-center`,
};

const MAC_ACTION = "min-block-native-button-large rounded-full px-sm";

const MAC_LOOK: AlertLook = {
  ...TODAYS_ALERT_LOOK,
  scrim: "bg-transparent",
  surface:
    "inline-native-dialog gap-none rounded-native-dialog border-none bg-native-dialog p-lg pbs-native-dialog-top shadow-native-dialog-lift backdrop-blur-glass backdrop-saturate-180",
  header:
    "flex-col items-start gap-native-dialog-text-gap px-native-dialog-text-inline",
  showsAppIcon: true,
  badge: "block-native-dialog-icon inline-native-dialog-icon mbe-2xs",
  title:
    "text-native-sheet-title leading-native-sheet-title font-native-sheet-title max-medium:text-native-sheet-title max-medium:leading-native-sheet-title max-medium:font-native-sheet-title",
  body: "gap-none",
  description:
    "gap-native-dialog-text-gap pbs-native-dialog-text-gap px-native-dialog-text-inline text-native-sheet-text leading-native-sheet-text tracking-native-sheet-text",
  actions: "grid-cols-1 gap-native-dialog-actions-gap mbs-lg",
  cancel: `${MAC_ACTION} bg-native-control-fill-hover`,
  confirm: MAC_ACTION,
  buttons: {
    cancel: { variant: "secondary" },
    confirm: { variant: "primary" },
  },
  actionOrder: ["confirm", "cancel"],
  defaultAction: { danger: "confirm", accent: "confirm" },
};

const MAC_DESTRUCTIVE_LOOK: AlertLook = {
  ...MAC_LOOK,
  surface: `${MAC_LOOK.surface} mbs-native-dialog-sheet-top mbe-auto`,
  buttons: {
    cancel: { variant: "secondary" },
    confirm: { variant: "destructive" },
  },
};

const ALERT_LOOKS = {
  ios: IOS_LOOK,
  android: ANDROID_LOOK,
  linux: TODAYS_ALERT_LOOK,
  macos: TODAYS_ALERT_LOOK,
  windows: WINDOWS_LOOK,
} satisfies Record<Platform, AlertLook>;

export type ConfirmPhoneLook = "sheet" | "dialog";

export type IosPhoneConfirmLook = "actionSheet";

export type MacConfirmLook = "alert" | "destructiveAlert";

export type AndroidPhoneConfirmLook = "iconDialog";

export interface ConfirmLooks {
  readonly iosPhone?: IosPhoneConfirmLook | undefined;
  readonly mac?: MacConfirmLook | undefined;
  readonly androidPhone?: AndroidPhoneConfirmLook | undefined;
}

function isIosActionSheet(platform: Platform, looks: ConfirmLooks): boolean {
  return platform === "ios" && looks.iosPhone === "actionSheet";
}

function isMacAlert(platform: Platform, looks: ConfirmLooks): boolean {
  return platform === "macos" && looks.mac !== undefined;
}

function isAndroidIconDialog(platform: Platform, looks: ConfirmLooks): boolean {
  return platform === "android" && looks.androidPhone === "iconDialog";
}

/** WinUI has no bottom sheets, so a Windows confirmation is always a ContentDialog. */
const HAS_BOTTOM_SHEETS = {
  ios: true,
  android: true,
  linux: true,
  macos: true,
  windows: false,
} satisfies Record<Platform, boolean>;

export function opensAsAlert(
  platform: Platform,
  phoneLook: ConfirmPhoneLook,
  looks: ConfirmLooks = {},
): boolean {
  return (
    phoneLook === "dialog" ||
    !HAS_BOTTOM_SHEETS[platform] ||
    isIosActionSheet(platform, looks) ||
    isMacAlert(platform, looks) ||
    isAndroidIconDialog(platform, looks)
  );
}

export function alertLook(
  platform: Platform,
  looks: ConfirmLooks = {},
): AlertLook {
  if (isMacAlert(platform, looks)) {
    return looks.mac === "destructiveAlert" ? MAC_DESTRUCTIVE_LOOK : MAC_LOOK;
  }
  if (isAndroidIconDialog(platform, looks)) {
    return ANDROID_ICON_DIALOG_LOOK;
  }
  return isIosActionSheet(platform, looks)
    ? IOS_ACTION_SHEET_LOOK
    : ALERT_LOOKS[platform];
}
