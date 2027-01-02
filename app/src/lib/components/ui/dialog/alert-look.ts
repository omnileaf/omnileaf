import type { ComponentProps } from "svelte";

import { cn } from "#lib/components/cn.ts";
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
  /** Whether the words scroll by themselves, above buttons that stay in sight. */
  readonly scrollsWords: boolean;
  readonly actions: string;
  readonly cancel: string;
  readonly confirm: string;
  /** What the button that confirms adds while it says what runs beside a spinner. */
  readonly busyConfirm: string;
  /** What the button that confirms adds while its answer deletes something for good. */
  readonly warningConfirm: string;
  readonly buttons: Readonly<Record<AlertAction, AlertButton>>;
  readonly actionOrder: readonly AlertAction[];
  readonly defaultAction: Readonly<Record<AlertTone, AlertAction>>;
}

export const ACCENT_CONFIRM_FILL =
  "bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-pressed";

export const CONTENT_DIALOG_PANEL =
  "inset-none m-auto flex flex-col gap-lg overflow-hidden rounded-panel border border-dialog-edge bg-dialog px-sheet-inline py-sheet-inline text-foreground fade-motion dialog-drop shadow-dialog block-fit inline-dialog max-block-dialog-over-keyboard max-inline-dialog-limit";

export const ANDROID_DIALOG_TITLE =
  "text-native-large-title/native-large-title font-native-large-title tracking-native-large-title";

/** What an Android phone shows as a sheet, in a dialog over the page it came from. */
export const ANDROID_SHEET_DIALOG = cn(
  CONTENT_DIALOG_PANEL,
  "gap-none border-none px-sm pbs-xl pbe-none",
);

/** As wide as a tablet draws what a phone shows as a sheet, for a dialog with a field. */
export const ANDROID_FIELD_DIALOG = "android:medium:inline-dialog";

/** The room an upright Android phone gives a dialog's field, which widens the dialog and never outgrows it. */
export const ANDROID_PHONE_DIALOG_FIELD =
  "android:max-medium:inline-android-dialog-field android:max-medium:min-inline-full android:max-medium:max-inline-full";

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
  scrollsWords: false,
  actions: "",
  cancel: "",
  confirm: "",
  busyConfirm: "",
  warningConfirm: "",
  buttons: {
    cancel: { look: "confirm-cancel" },
    confirm: { look: "confirm-danger" },
  },
  actionOrder: CANCEL_FIRST,
  defaultAction: CANCEL_BY_DEFAULT,
};

const IOS_ACTION =
  "ios:max-medium:rounded-full max-medium:bg-native-button-secondary max-medium:text-native-row-title max-medium:font-semibold max-medium:min-block-native-dialog-button max-medium:hover:bg-native-button-secondary max-medium:active:bg-native-button-secondary max-medium:active:tint-native-button-secondary-pressed";

/** Lets the words scroll while a question's title and buttons stay in sight, as an iPhone's do. */
const IOS_SCROLLED_WORDS =
  "max-medium:overflow-y-auto max-medium:min-block-touch-target focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

const IOS_LOOK: AlertLook = {
  ...TODAYS_ALERT_LOOK,
  scrim: "max-medium:bg-native-scrim",
  surface:
    "max-medium:inline-native-dialog max-medium:gap-none max-medium:border-none max-medium:p-lg max-medium:rounded-native-dialog max-medium:bg-native-dialog max-medium:backdrop-blur-glass max-medium:backdrop-saturate-180",
  header: "max-medium:shrink-0",
  badge: "max-medium:hidden",
  title:
    "max-medium:pbs-sm max-medium:px-native-dialog-text-inline max-medium:text-native-row-title max-medium:font-semibold",
  body: "max-medium:gap-none",
  description: `max-medium:pbs-native-dialog-text-gap max-medium:px-native-dialog-text-inline ${IOS_SCROLLED_WORDS}`,
  scrollsWords: true,
  actions:
    "max-medium:mbs-xl max-medium:flex max-medium:shrink-0 max-medium:flex-wrap-reverse max-medium:*:flex-1 max-medium:*:wrap-normal",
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
  header: IOS_LOOK.header,
  badge: IOS_LOOK.badge,
  title: `${IOS_ROW_TEXT} max-medium:pbs-sm max-medium:px-sm max-medium:font-semibold`,
  body: IOS_LOOK.body,
  description: `${IOS_ROW_TEXT} max-medium:pbs-native-dialog-text-gap max-medium:px-sm ${IOS_SCROLLED_WORDS}`,
  scrollsWords: true,
  actions:
    "max-medium:mbs-xl max-medium:shrink-0 max-medium:flex max-medium:flex-col",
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

/** On Android, buttons that do not fit side by side stack with the last one, which confirms, on top. */
export const STACKS_CONFIRM_ON_TOP = "android:flex-wrap-reverse";

const ANDROID_TEXT_BUTTON =
  "shrink-0 bg-transparent px-md text-native-on-button-plain wrap-anywhere whitespace-normal max-inline-full hover:bg-transparent active:bg-transparent";

const ANDROID_LOOK: AlertLook = {
  ...TODAYS_ALERT_LOOK,
  scrim:
    "bg-native-scrim motion-sheets:duration-flyout motion-sheets:ease-emphasized-decelerate motion-sheets:closed:duration-surface-close motion-sheets:closed:ease-emphasized-accelerate fade-when-reduced",
  surface:
    "fade-when-reduced gap-none rounded-native-dialog border-none p-xl inline-max min-inline-android-dialog max-inline-android-dialog-widest",
  badge: "hidden",
  title: `pbe-lg wrap-anywhere ${ANDROID_DIALOG_TITLE} max-medium:text-native-large-title/native-large-title`,
  body: "-mx-md gap-xl px-md",
  description: "text-native-row-subtitle text-muted",
  actions: "mbs-none flex flex-wrap-reverse justify-end gap-sm",
  cancel: ANDROID_TEXT_BUTTON,
  confirm: ANDROID_TEXT_BUTTON,
  busyConfirm: "flex-wrap wrap-normal",
  warningConfirm: "text-native-on-button-destructive",
  buttons: {
    cancel: { variant: "plain" },
    confirm: { variant: "plain" },
  },
  actionOrder: CANCEL_FIRST,
  defaultAction: CANCEL_BY_DEFAULT,
};

const ANDROID_ICON_DIALOG_LOOK: AlertLook = {
  ...ANDROID_LOOK,
  header: "flex-col gap-lg",
  badge:
    "bg-transparent text-native-secondary block-native-icon inline-native-icon [&>:is(svg,[data-icon])]:block-native-icon [&>:is(svg,[data-icon])]:inline-native-icon",
  title: `${ANDROID_LOOK.title} text-center`,
};

/** For a question with more than words in it, which scroll while its buttons stay in sight. */
const ANDROID_CHOICE_DIALOG_LOOK: AlertLook = {
  ...ANDROID_ICON_DIALOG_LOOK,
  description: `${ANDROID_LOOK.description} -m-xs overflow-y-auto p-xs min-block-touch-target focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`,
  scrollsWords: true,
  actions: `${ANDROID_LOOK.actions} shrink-0`,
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

export type AndroidPhoneConfirmLook = "iconDialog" | "choiceDialog";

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

function isAndroidDialog(platform: Platform, looks: ConfirmLooks): boolean {
  return platform === "android" && looks.androidPhone !== undefined;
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
    isAndroidDialog(platform, looks)
  );
}

export function alertLook(
  platform: Platform,
  looks: ConfirmLooks = {},
): AlertLook {
  if (isMacAlert(platform, looks)) {
    return looks.mac === "destructiveAlert" ? MAC_DESTRUCTIVE_LOOK : MAC_LOOK;
  }
  if (isAndroidDialog(platform, looks)) {
    return looks.androidPhone === "choiceDialog"
      ? ANDROID_CHOICE_DIALOG_LOOK
      : ANDROID_ICON_DIALOG_LOOK;
  }
  return isIosActionSheet(platform, looks)
    ? IOS_ACTION_SHEET_LOOK
    : ALERT_LOOKS[platform];
}
