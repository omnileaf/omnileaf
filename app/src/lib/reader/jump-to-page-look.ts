import type { ComponentProps } from "svelte";

import type Button from "#lib/components/ui/button/button.svelte";
import { cn } from "#lib/components/cn.ts";
import {
  alertLook,
  ANDROID_DIALOG_TITLE,
  ANDROID_FIELD_DIALOG,
  CONTENT_DIALOG_PANEL,
} from "#lib/components/ui/dialog/alert-look.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

const ANDROID_ALERT = alertLook("android");

type ButtonFace = Pick<
  ComponentProps<typeof Button>,
  "look" | "size" | "variant"
>;

export interface JumpToPageLook {
  /** What holds the question in a window wider than a phone's. */
  readonly panel: string;
  readonly scrim: string;
  readonly sheet: string;
  readonly content: string;
  readonly title: string;
  readonly form: string;
  readonly field: string;
  readonly holder: string;
  readonly input: string;
  readonly wholeRow: string;
  readonly underTheField: string;
  /** The range once the message under it says the same. */
  readonly toldRange: string;
  readonly actions: string;
  readonly cancel: string;
  readonly submit: string;
  readonly faces: Readonly<Record<"cancel" | "submit", ButtonFace>>;
  /** Whether the field carries its label in its outline. */
  readonly isOutlined: boolean;
  /** Whether title, field and buttons scroll as one, to be placed over the keyboard together. */
  readonly scrollsAsOne: boolean;
  /** Whether label and hint scroll under the title and the buttons, which stay, and wait out of sight where only the field fits. */
  readonly scrollsUnderTheTitle: boolean;
}

const STACKED: JumpToPageLook = {
  panel: CONTENT_DIALOG_PANEL,
  scrim: "",
  sheet: "",
  content: "contents",
  title: "font-bold text-dialog-title max-medium:text-sheet-title",
  form: "flex flex-col gap-lg overflow-y-auto p-xs",
  field: "flex flex-col gap-xs",
  holder: "contents",
  input: "",
  wholeRow: "",
  underTheField: "",
  toldRange: "",
  actions: "flex-wrap justify-end",
  cancel: "",
  submit: "",
  faces: {
    cancel: { look: "confirm-cancel" },
    submit: { look: "dialog-primary" },
  },
  isOutlined: false,
  scrollsAsOne: false,
  scrollsUnderTheTitle: false,
};

const ANDROID_STACKED: JumpToPageLook = {
  ...STACKED,
  panel: cn(CONTENT_DIALOG_PANEL, ANDROID_ALERT.surface, ANDROID_FIELD_DIALOG),
  scrim: ANDROID_ALERT.scrim,
};

const ANDROID_TABLET: JumpToPageLook = {
  ...ANDROID_STACKED,
  title: `${ANDROID_DIALOG_TITLE} pbe-lg`,
  form: "-mx-md flex flex-col gap-xl overflow-y-auto px-md pbs-sm",
  underTheField: "px-lg",
  actions: "flex-wrap-reverse justify-end",
  cancel: ANDROID_ALERT.cancel,
  submit: ANDROID_ALERT.confirm,
  faces: {
    cancel: ANDROID_ALERT.buttons.cancel,
    submit: ANDROID_ALERT.buttons.confirm,
  },
  isOutlined: true,
};

const ANDROID_PHONE: JumpToPageLook = {
  ...ANDROID_STACKED,
  content: "flex flex-col gap-lg overflow-y-auto",
  form: "flex flex-col gap-lg p-xs",
  toldRange: "keyboard-shown:hidden",
  actions: "flex-wrap-reverse justify-end",
  scrollsAsOne: true,
};

/** The buttons stand beside the field and the margins shrink while typing, since the keyboard leaves a phone on its side little more than one row. */
const ON_ITS_SIDE: JumpToPageLook = {
  ...ANDROID_STACKED,
  sheet: "medium:keyboard-shown:pbs-2xl medium:keyboard-shown:pbe-xs",
  content: "flex flex-col gap-sm overflow-y-auto",
  title: "font-bold text-sheet-title",
  form: "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-md gap-y-xs p-xs",
  field: "contents",
  input: "keyboard-shown:py-none",
  wholeRow: "col-span-full",
  underTheField: "col-span-full",
  toldRange: "keyboard-shown:hidden",
  actions: "col-start-2 row-start-2",
  cancel: "medium:border-none medium:bg-chip",
  submit: "",
  isOutlined: false,
  scrollsAsOne: true,
};

const SQUEEZED = "iphone-side:min-block-squeezed-button iphone-side:py-none";

/** On its side the buttons stand in the title's row and the field scrolls under them, since iOS lays its keyboard over the sheet without shortening the window. */
const IPHONE: JumpToPageLook = {
  ...STACKED,
  sheet:
    "iphone-side:mbe-keyboard iphone-side:max-block-over-keyboard iphone-side:border-be-0 iphone-side:overflow-hidden iphone-side:pbe-sheet-foot-over-keyboard",
  content:
    "contents iphone-side:-mbs-keyboard-squeeze iphone-side:grid iphone-side:grid-cols-jump-to-page iphone-side:items-center iphone-side:gap-squeezed-gap iphone-side:min-block-none",
  title: `${STACKED.title} iphone-side:col-start-1 iphone-side:row-start-1 iphone-side:text-sheet-title-over-keyboard`,
  form: `${STACKED.form} iphone-side:contents`,
  field: `${STACKED.field} iphone-side:col-span-2 iphone-side:row-start-2 iphone-side:self-stretch iphone-side:overflow-y-auto iphone-side:p-xs iphone-side:min-block-none`,
  holder: "flex flex-none flex-col justify-center",
  input: "iphone-side:py-squeezed-field",
  actions: `${STACKED.actions} iphone-side:col-start-2 iphone-side:row-start-1 iphone-side:flex-nowrap`,
  cancel: SQUEEZED,
  submit: SQUEEZED,
  scrollsUnderTheTitle: true,
};

const HALF_THE_ALERT = "inline-full rounded-full";

const IPAD: JumpToPageLook = {
  ...IPHONE,
  panel:
    "inset-none m-auto flex flex-col gap-lg overflow-hidden rounded-native-dialog bg-native-dialog p-lg text-foreground fade-motion dialog-drop shadow-dialog backdrop-blur-glass backdrop-saturate-180 block-fit inline-native-dialog max-block-dialog-limit max-inline-dialog-limit",
  title:
    "mx-xs px-native-dialog-text-inline pbs-sm font-bold text-native-row-title",
  field: `${IPHONE.field} px-native-dialog-text-inline`,
  actions: "flex-wrap-reverse *:flex-1",
  cancel: HALF_THE_ALERT,
  submit: HALF_THE_ALERT,
  faces: {
    cancel: { variant: "secondary", size: "large" },
    submit: { variant: "primary", size: "large" },
  },
};

export function jumpToPageLook(
  platform: Platform,
  {
    isOn,
    isOnItsSide,
  }: {
    readonly isOn: boolean;
    readonly isOnItsSide: boolean;
  },
  isOnIpad = false,
): JumpToPageLook {
  if (platform === "ios") {
    return isOnIpad ? IPAD : IPHONE;
  }
  if (isOnItsSide) {
    return ON_ITS_SIDE;
  }
  if (isOn) {
    return ANDROID_PHONE;
  }
  return platform === "android" ? ANDROID_TABLET : STACKED;
}
