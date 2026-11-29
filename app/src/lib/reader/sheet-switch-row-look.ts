import {
  ROW_FOCUS_RING,
  ROW_SUBTITLE_MUTED_TYPE,
  ROW_TITLE_TYPE,
} from "#lib/components/ui/item/looks.ts";
import { ANDROID_SHEET_BLEED } from "#lib/settings/android-flush-look.ts";
import { DISABLED_ROW } from "#lib/settings/setting-row-look.ts";

export interface SheetSwitchRowLook {
  readonly row: string;
  readonly rowWithLine: string;
  readonly words: string;
  readonly label: string;
  readonly line: string;
  readonly disabledRow: string;
  readonly disabledWords: string;
  readonly alignsThreeLines: boolean;
}

export const TODAYS_SWITCH_ROW: SheetSwitchRowLook = {
  row: "flex items-center gap-md py-setting-grid-pad text-start min-block-setting-grid-row focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  rowWithLine: "",
  words: "flex flex-1 flex-col gap-2xs min-inline-none",
  label: "text-small font-medium",
  line: "text-caption text-muted",
  disabledRow: "text-muted",
  disabledWords: "",
  alignsThreeLines: false,
};

export const ANDROID_SHEET_SWITCH_ROW: SheetSwitchRowLook = {
  row: `${ANDROID_SHEET_BLEED} flex items-center gap-lg ps-lg pe-xl py-sm text-start min-block-native-row data-[lines=three]:items-start ${ROW_FOCUS_RING}`,
  rowWithLine: "py-md min-block-native-row-two",
  words: "flex flex-1 flex-col min-inline-none",
  label: ROW_TITLE_TYPE,
  line: ROW_SUBTITLE_MUTED_TYPE,
  disabledRow: "",
  disabledWords: DISABLED_ROW,
  alignsThreeLines: true,
};
