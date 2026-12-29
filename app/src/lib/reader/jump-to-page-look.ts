export interface JumpToPageLook {
  readonly content: string;
  readonly title: string;
  readonly form: string;
  readonly field: string;
  readonly wholeRow: string;
  readonly underTheField: string;
  readonly actions: string;
  readonly cancel: string;
}

const STACKED: JumpToPageLook = {
  content: "contents",
  title: "text-dialog-title max-medium:text-sheet-title",
  form: "flex flex-col gap-lg overflow-y-auto p-xs",
  field: "flex flex-col gap-xs",
  wholeRow: "",
  underTheField: "",
  actions: "flex-wrap justify-end",
  cancel: "",
};

/** The buttons stand beside the field and everything scrolls together, since the keyboard leaves a phone on its side little more than one row. */
const ON_ITS_SIDE: JumpToPageLook = {
  content: "flex flex-col gap-sm overflow-y-auto",
  title: "text-sheet-title",
  form: "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-md gap-y-xs p-xs",
  field: "contents",
  wholeRow: "col-span-full",
  underTheField: "col-span-full",
  actions: "col-start-2 row-start-2",
  cancel: "medium:border-none medium:bg-chip",
};

export function jumpToPageLook(isOnItsSide: boolean): JumpToPageLook {
  return isOnItsSide ? ON_ITS_SIDE : STACKED;
}
