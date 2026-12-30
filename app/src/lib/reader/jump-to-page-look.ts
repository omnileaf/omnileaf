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
  /** Whether title, field and buttons scroll as one, to be placed over the keyboard together. */
  readonly scrollsAsOne: boolean;
}

const STACKED: JumpToPageLook = {
  sheet: "",
  content: "contents",
  title: "text-dialog-title max-medium:text-sheet-title",
  form: "flex flex-col gap-lg overflow-y-auto p-xs",
  field: "flex flex-col gap-xs",
  input: "",
  wholeRow: "",
  underTheField: "",
  toldRange: "",
  actions: "flex-wrap justify-end",
  cancel: "",
  scrollsAsOne: false,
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
  title: "text-sheet-title",
  form: "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-md gap-y-xs p-xs",
  field: "contents",
  input: "keyboard-shown:py-none",
  wholeRow: "col-span-full",
  underTheField: "col-span-full",
  toldRange: "keyboard-shown:hidden",
  actions: "col-start-2 row-start-2",
  cancel: "medium:border-none medium:bg-chip",
  scrollsAsOne: true,
};

export function jumpToPageLook({
  isOn,
  isOnItsSide,
}: {
  readonly isOn: boolean;
  readonly isOnItsSide: boolean;
}): JumpToPageLook {
  if (isOnItsSide) {
    return ON_ITS_SIDE;
  }
  return isOn ? ANDROID_PHONE : STACKED;
}
