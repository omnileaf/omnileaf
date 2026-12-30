import { SETTING_LABEL, IOS_SHEET_NOTE } from "./sheet-row-look.ts";
import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
import { DISABLED_ROW } from "#lib/settings/setting-row-look.ts";

export interface SheetSwitchRowLook {
  readonly row: string;
  readonly words: string;
  readonly label: string;
  readonly line: string;
  readonly disabledRow: string;
  readonly disabledWords: string;
}

export const TODAYS_SWITCH_ROW: SheetSwitchRowLook = {
  row: "flex items-center gap-md py-setting-grid-pad text-start min-block-setting-grid-row focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  words: "flex flex-1 flex-col gap-2xs min-inline-none",
  label: SETTING_LABEL,
  line: `text-caption text-muted ${IOS_SHEET_NOTE}`,
  disabledRow: "text-muted",
  disabledWords: "",
};

export const ANDROID_SHEET_SWITCH_ROW: SheetSwitchRowLook = {
  row: `flex items-center gap-md border-be border-border py-sm text-start min-block-sheet-row ${ROW_FOCUS_RING}`,
  words: "flex flex-1 flex-col min-inline-none",
  label: "text-body tracking-normal",
  line: "text-detail tracking-normal text-muted",
  disabledRow: "",
  disabledWords: DISABLED_ROW,
};
