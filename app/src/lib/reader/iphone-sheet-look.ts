import {
  ROW_FOCUS_RING,
  ROW_SUBTITLE_MUTED_TYPE,
  ROW_TITLE_TYPE,
} from "#lib/components/ui/item/looks.ts";
import { DISABLED_ROW } from "#lib/settings/setting-row-look.ts";

import type { SheetSwitchRowLook } from "./sheet-switch-row-look.ts";

/** Holds the iPhone's rows in one raised card, whose first row leaves out the hairline the others draw above themselves. */
export const IPHONE_SHEET_CARD =
  "flex flex-col overflow-clip rounded-native-group bg-native-group *:first:border-bs-0";

/** Holds the light sliders, which come in a list of their own, in one card. */
export const IPHONE_LIGHT_CARD = `${IPHONE_SHEET_CARD} *:*:first:border-bs-0`;

/** Ends a card of the iPhone's sheet with an action as wide as its rows. */
export const IPHONE_SHEET_ACTION =
  "justify-start rounded-none border-0 border-bs border-native-row-rule px-list-row text-start text-native-row-title min-block-sheet-row-ios";

/** Names a card of the iPhone's sheet from above it. */
export const IPHONE_SHEET_HEADING =
  "px-list-row pbe-native-group-head-below text-native-row-subtitle leading-native-row-subtitle font-native-group-heading tracking-native-row-subtitle text-muted";

export const IPHONE_SHEET_SWITCH_ROW: SheetSwitchRowLook = {
  row: `flex items-center gap-md border-bs border-native-row-rule px-list-row py-sm text-start min-block-sheet-row-ios ${ROW_FOCUS_RING}`,
  words: "flex flex-1 flex-col min-inline-none",
  label: ROW_TITLE_TYPE,
  line: ROW_SUBTITLE_MUTED_TYPE,
  disabledRow: "",
  disabledWords: DISABLED_ROW,
};
