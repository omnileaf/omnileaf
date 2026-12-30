import {
  alertLook,
  ANDROID_DIALOG_TITLE,
} from "#lib/components/ui/dialog/alert-look.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

const ANDROID_ALERT = alertLook("android");

export interface JumpToPageLook {
  readonly sheet: string;
  readonly content: string;
  readonly title: string;
  readonly form: string;
  readonly field: string;
  readonly input: string;
  readonly wholeRow: string;
  readonly underTheField: string;
  /** The range once the message under it says the same. */
  readonly toldRange: string;
  readonly actions: string;
  readonly cancel: string;
  readonly submit: string;
  /** Whether the field carries its label in its outline. */
  readonly isOutlined: boolean;
  /** Whether title, field and buttons scroll as one, to be placed over the keyboard together. */
  readonly scrollsAsOne: boolean;
}

const STACKED: JumpToPageLook = {
  sheet: "",
  content: "contents",
  title: "font-bold text-dialog-title max-medium:text-sheet-title",
  form: "flex flex-col gap-lg overflow-y-auto p-xs",
  field: "flex flex-col gap-xs",
  input: "",
  wholeRow: "",
  underTheField: "",
  toldRange: "",
  actions: "flex-wrap justify-end",
  cancel: "",
  submit: "",
  isOutlined: false,
  scrollsAsOne: false,
};

const ANDROID_TABLET: JumpToPageLook = {
  ...STACKED,
  title: `${ANDROID_DIALOG_TITLE} pbe-lg`,
  form: "-mx-md flex flex-col gap-xl overflow-y-auto px-md pbs-sm",
  underTheField: "px-lg",
  actions: "flex-wrap-reverse justify-end",
  cancel: ANDROID_ALERT.cancel,
  submit: ANDROID_ALERT.confirm,
  isOutlined: true,
};

const ANDROID_PHONE: JumpToPageLook = {
  ...STACKED,
  content: "flex flex-col gap-lg overflow-y-auto",
  form: "flex flex-col gap-lg p-xs",
  toldRange: "keyboard-shown:hidden",
  actions: "flex-wrap-reverse justify-end",
  scrollsAsOne: true,
};

/** The buttons stand beside the field and the margins shrink while typing, since the keyboard leaves a phone on its side little more than one row. */
const ON_ITS_SIDE: JumpToPageLook = {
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

/** On its side the buttons stand in the title's row and the field scrolls under them, since iOS lays its keyboard over the sheet without shortening the window. */
const IPHONE: JumpToPageLook = {
  ...STACKED,
  sheet:
    "iphone-side:mbe-keyboard iphone-side:max-block-over-keyboard iphone-side:overflow-hidden iphone-side:pbe-sheet-foot-over-keyboard",
  content:
    "contents iphone-side:grid iphone-side:grid-cols-jump-to-page iphone-side:items-center iphone-side:gap-md iphone-side:min-block-none",
  title: `${STACKED.title} iphone-side:col-start-1 iphone-side:row-start-1`,
  form: `${STACKED.form} iphone-side:contents`,
  field: `${STACKED.field} iphone-side:col-span-2 iphone-side:row-start-2 iphone-side:overflow-y-auto iphone-side:p-xs`,
  actions: `${STACKED.actions} iphone-side:col-start-2 iphone-side:row-start-1 iphone-side:flex-nowrap`,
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
): JumpToPageLook {
  if (platform === "ios") {
    return IPHONE;
  }
  if (isOnItsSide) {
    return ON_ITS_SIDE;
  }
  if (isOn) {
    return ANDROID_PHONE;
  }
  return platform === "android" ? ANDROID_TABLET : STACKED;
}
