import {
  ITEM_LOOKS,
  ROW_FOCUS_RING,
  ROW_SUBTITLE_MUTED_TYPE,
  ROW_SUBTITLE_TYPE,
} from "#lib/components/ui/item/looks.ts";
import {
  ACCENT_COVER_RING,
  ACCENT_TITLE,
} from "#lib/library/accent-selection-look.ts";
import {
  GROUPED_FOOTNOTE_TYPE,
  GROUPED_GROUP_LOOK,
} from "#lib/library/group-look.ts";
import { ANDROID_SUBHEADING } from "#lib/library/filter-sheet-look.ts";
import { ANDROID_LIST_COVER } from "#lib/library/list-row-look.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { GROUP_PLATE } from "#lib/page/plates.ts";

export interface NotConnectedResultLook {
  readonly opens: string;
  readonly cover: string;
  readonly title: string;
  readonly mark: string;
  readonly line: string;
  readonly tag: string;
  readonly find: string;
  readonly findButton: string;
  readonly chapterItem: string;
  readonly chapterOpens: string;
  readonly chapterFind: string;
}

export interface SearchLook {
  readonly heading: string;
  readonly title: string;
  readonly line: string;
  readonly mark: string;
  readonly selectsOnClick: boolean;
  readonly isListbox: boolean;
  readonly opens: string;
  readonly section: string;
  readonly grid: string;
  readonly coversFit: string;
  readonly coversPerRow: string;
  readonly cover: string;
  readonly result: string;
  readonly words: string;
  readonly selectedCover: string;
  readonly selectedTitle: string;
  readonly notConnected: NotConnectedResultLook | undefined;
}

const TODAYS_MARK = "rounded-badge bg-chip text-foreground";
const NATIVE_MARK = "rounded-none bg-native-accent-soft text-inherit";
const ANDROID_MARK = "rounded-none bg-transparent font-medium text-inherit";

export const TODAYS_SEARCH_LOOK: SearchLook = {
  heading: "font-semibold",
  title: "truncate text-lead font-semibold large:text-small",
  line: "text-caption text-muted",
  mark: TODAYS_MARK,
  selectsOnClick: false,
  isListbox: true,
  opens: "",
  section: "flex flex-col gap-sm large:gap-label",
  grid: "grid-cols-1 gap-sm large:covers-gap-xl large:covers-row-gap-cover-row-wide",
  coversFit: "large:grid-cols-covers-fit",
  coversPerRow: "large:grid-cols-covers-per-row",
  cover:
    "rounded-result-cover inline-result-cover large:box-border large:rounded-cover large:inline-full",
  result:
    "flex cursor-default items-center gap-md rounded-card min-inline-none aria-selected:bg-accent-soft large:flex-col large:items-stretch large:gap-sm large:rounded-cover large:aria-selected:bg-transparent large:aria-selected:outline-2 large:aria-selected:outline-offset-4 large:aria-selected:outline-accent",
  words: "gap-2xs",
  selectedCover: "",
  selectedTitle: "",
  notConnected: undefined,
};

export const NATIVE_SEARCH_LOOK: SearchLook = {
  ...TODAYS_SEARCH_LOOK,
  mark: NATIVE_MARK,
  heading:
    "text-native-row-title/native-row-title tracking-native-row-title font-native-group-header text-muted",
  title:
    "truncate text-native-row-title/native-row-title font-native-row-title tracking-native-row-title",
  line: ROW_SUBTITLE_MUTED_TYPE,
};

const ANDROID_NOT_CONNECTED_RESULT: NotConnectedResultLook = {
  opens: "contents",
  cover: "opacity-45",
  title: "text-muted",
  mark: "",
  line: "flex flex-wrap items-center gap-sm",
  tag: "ms-auto",
  find: "flex shrink-0 items-center justify-center rounded-full text-muted transition-control block-touch-target inline-touch-target hover:tint-hover active:tint-pressed",
  findButton: "",
  chapterItem: "",
  chapterOpens: "",
  chapterFind: "",
};

export const ANDROID_PHONE_ICON_BUTTON_STATES =
  "not-disabled:hover:before:bg-transparent not-disabled:active:before:bg-transparent hover:tint-hover active:tint-pressed";

const ANDROID_PHONE_FIND_BUTTON =
  "relative text-muted block-native-button inline-native-button before:absolute before:inset-e-none before:block-touch-target before:inline-touch-target";

const ANDROID_PHONE_FIND = `${ANDROID_PHONE_FIND_BUTTON} -me-lg`;

const ANDROID_PHONE_NOT_CONNECTED_RESULT: NotConnectedResultLook = {
  ...ANDROID_NOT_CONNECTED_RESULT,
  opens:
    "flex flex-1 items-center gap-lg self-stretch -ms-lg -my-md ps-lg py-md pe-xl min-inline-none in-aria-selected:bg-accent-soft",
  mark: "text-foreground",
  find: `flex shrink-0 items-center justify-center self-start rounded-full -mbs-md transition-control before:inset-bs-none hover:tint-hover active:tint-pressed ${ANDROID_PHONE_FIND}`,
  findButton: `self-start -mbs-md before:inset-bs-none ${ANDROID_PHONE_FIND} ${ANDROID_PHONE_ICON_BUTTON_STATES}`,
  chapterItem: "gap-lg",
  chapterOpens: "pe-xl",
  chapterFind: `${ANDROID_PHONE_FIND_BUTTON} ${ANDROID_PHONE_ICON_BUTTON_STATES}`,
};

export const ANDROID_SEARCH_LOOK: SearchLook = {
  ...NATIVE_SEARCH_LOOK,
  title:
    "line-clamp-2 text-native-row-title/native-row-title font-native-row-title tracking-native-row-title",
  mark: ANDROID_MARK,
  isListbox: false,
  opens: `flex flex-1 items-center gap-lg self-stretch -mx-lg -my-md px-lg py-md text-start min-inline-none active:bg-accent-soft ${ROW_FOCUS_RING}`,
  heading: `pbs-lg pbe-sm ${ANDROID_SUBHEADING}`,
  section: "flex flex-col pbe-md",
  grid: "-ms-page-start -me-page-end grid-cols-1",
  cover: ANDROID_LIST_COVER,
  result:
    "flex cursor-default items-center gap-lg px-lg py-md min-inline-none aria-selected:bg-accent-soft aria-selected:has-data-away:bg-transparent",
  words: "gap-none",
  notConnected: ANDROID_PHONE_NOT_CONNECTED_RESULT,
};

export const ANDROID_TABLET_SEARCH_LOOK: SearchLook = {
  ...TODAYS_SEARCH_LOOK,
  notConnected: ANDROID_NOT_CONNECTED_RESULT,
};

export const MACOS_SEARCH_LOOK: SearchLook = {
  ...TODAYS_SEARCH_LOOK,
  heading:
    "text-native-title-bar-title/native-title-bar-title font-native-title-bar-title tracking-native-title-bar-title macos:inactive:text-muted",
  title:
    "line-clamp-2 text-native-button/native-button font-native-button tracking-native-search-title",
  line: "text-native-sheet-text/native-sheet-text tracking-native-sheet-text text-muted",
  mark: "rounded-native-search-hit bg-warning-soft text-on-warning",
  selectsOnClick: true,
  section: "flex flex-col gap-sm",
  grid: "covers-gap-cover-row covers-row-gap-xl",
  coversFit: "grid-cols-4 large:grid-cols-covers-fit",
  coversPerRow: "grid-cols-4 large:grid-cols-covers-per-row",
  cover: "box-border! rounded-cover inline-full",
  result:
    "flex cursor-default select-none flex-col items-stretch gap-sm min-inline-none",
  selectedCover: ACCENT_COVER_RING,
  selectedTitle: ACCENT_TITLE,
};

export function searchLook(
  platform: Platform,
  phone: "ios" | "android" | undefined,
): SearchLook {
  if (platform === "macos") {
    return MACOS_SEARCH_LOOK;
  }
  if (phone === "android") {
    return ANDROID_SEARCH_LOOK;
  }
  if (platform === "android") {
    return ANDROID_TABLET_SEARCH_LOOK;
  }
  return phone === "ios" ? NATIVE_SEARCH_LOOK : TODAYS_SEARCH_LOOK;
}

export interface StartLook {
  readonly body: string;
  readonly section: string;
  readonly head: string;
  readonly heading: string;
  readonly headingBesideAction: string;
  readonly clear: { readonly look: "text" } | { readonly variant: "plain" };
  readonly rows: string;
  readonly row: string;
  readonly staticRow: string;
  readonly lead: string;
  readonly note: string;
  readonly iconSize: number;
  readonly filterSection: string;
  readonly example: string;
  readonly filters: string;
  readonly word: string;
  readonly soonWord: string | undefined;
}

const TODAYS_WORD_BOX =
  "rounded-badge bg-chip px-sm py-2xs font-mono text-detail";
const TODAYS_WORD = `${TODAYS_WORD_BOX} text-foreground`;
const ANDROID_WORD_BOX = `block rounded-filter-word bg-chip px-filter-word py-2xs font-mono ${ROW_SUBTITLE_TYPE}`;
const NATIVE_WORD =
  "flex items-center rounded-full bg-native-button-outline font-ui px-md text-foreground text-native-button/native-button font-native-button tracking-native-button min-block-native-segment";

const TODAYS_ROW = "flex items-center gap-md py-md";

export const TODAYS_START_LOOK: StartLook = {
  body: "flex flex-col gap-section-gap pbs-md large:gap-xl",
  section: "flex flex-col gap-xs",
  head: "flex items-center justify-between gap-sm",
  heading: TODAYS_SEARCH_LOOK.heading,
  headingBesideAction: TODAYS_SEARCH_LOOK.heading,
  clear: { look: "text" },
  rows: "flex flex-col divide-y divide-border",
  row: `${TODAYS_ROW} rounded-control text-start transition-control inline-full hover:tint-hover active:tint-pressed`,
  staticRow: TODAYS_ROW,
  lead: "flex shrink-0 text-muted",
  note: "text-detail text-muted",
  iconSize: 16,
  filterSection: "flex flex-col gap-sm",
  example: "text-detail text-muted",
  filters: "flex flex-wrap gap-sm",
  word: TODAYS_WORD,
  soonWord: undefined,
};

export const NATIVE_START_LOOK: StartLook = {
  body: "flex flex-col gap-md pbs-md",
  section: "flex flex-col",
  head: "flex items-center justify-between gap-sm ps-lg pe-native-group-head-end mbe-native-group-head-below min-block-native-button",
  heading: GROUPED_GROUP_LOOK.heading,
  headingBesideAction: NATIVE_SEARCH_LOOK.heading,
  clear: { variant: "plain" },
  rows: `row-rules overflow-hidden ${GROUP_PLATE}`,
  row: `${ITEM_LOOKS.row} ${ROW_FOCUS_RING}`,
  staticRow: ITEM_LOOKS["row-static"],
  lead: "flex shrink-0 items-center justify-center text-muted inline-native-row-lead",
  note: "text-detail text-muted",
  iconSize: 20,
  filterSection: "flex flex-col",
  example: `px-lg mbe-sm ${GROUPED_FOOTNOTE_TYPE}`,
  filters: "flex flex-wrap gap-sm px-lg",
  word: NATIVE_WORD,
  soonWord: undefined,
};

export const ANDROID_START_LOOK: StartLook = {
  body: "flex flex-col gap-lg pbs-xs",
  section: "flex flex-col",
  head: "-me-page-end flex items-center justify-between gap-sm pe-sm",
  heading: ANDROID_SEARCH_LOOK.heading,
  headingBesideAction: ANDROID_SEARCH_LOOK.heading,
  clear: { variant: "plain" },
  rows: "-ms-page-start -me-page-end flex flex-col",
  row: `${ITEM_LOOKS.row} ${ROW_FOCUS_RING}`,
  staticRow: ITEM_LOOKS["row-static"],
  lead: "flex shrink-0 items-center justify-center text-muted",
  note: "text-native-label-small/native-label-small font-native-label-small tracking-native-label-small text-muted",
  iconSize: 24,
  filterSection: "flex flex-col",
  example: `${ROW_SUBTITLE_MUTED_TYPE} pbs-xs pbe-sm`,
  filters: "flex flex-wrap gap-sm pbe-sm",
  word: `${ANDROID_WORD_BOX} text-foreground`,
  soonWord: `${ANDROID_WORD_BOX} text-muted`,
};

export function startLook(isNative: boolean, isMaterial = false): StartLook {
  if (isMaterial) {
    return ANDROID_START_LOOK;
  }
  return isNative ? NATIVE_START_LOOK : TODAYS_START_LOOK;
}

export type FilterPlace = "token" | "field" | "row";

export const ANDROID_SEARCH_VIEW = {
  ground:
    "-ms-page-start -me-page-end isolate shrink-0 -mbs-page-top -mbe-xl bg-native-search-view ps-page-start pe-page-end pbs-safe-top before:fixed before:inset-none before:-z-10 before:bg-native-search-view min-block-dvh",
  results: "pbe-safe-bottom",
  bar: "-ms-page-start -me-page-end shrink-0 border-be border-native-button-outline-edge px-sm min-block-native-search-view-bar",
  field:
    "flex-1 gap-md rounded-none border-0 bg-transparent px-xs shadow-none block-auto min-inline-none min-block-none",
  back: "relative block-native-button inline-native-button before:absolute before:block-touch-target before:inline-touch-target",
  clear: "relative shrink-0 text-muted block-touch-target inline-touch-target",
  clearAtEdge:
    "relative shrink-0 text-muted -me-sm block-touch-target inline-touch-target",
  narrowed: "mbe-md text-native-row-subtitle text-muted",
} as const;
