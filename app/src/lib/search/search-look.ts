import {
  ITEM_LOOKS,
  ROW_FOCUS_RING,
  ROW_SUBTITLE_MUTED_TYPE,
  ROW_SUBTITLE_TYPE,
  ROW_TITLE_TYPE,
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
import { FLOATING_GLASS } from "#lib/navigation/tab-bar.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";
import { GROUP_PLATE } from "#lib/page/plates.ts";

export interface NotConnectedResultLook {
  readonly opens: string;
  readonly cover: string;
  readonly title: string;
  readonly mark: string;
  readonly line: string;
  readonly tag: string;
  readonly findButton: string;
  readonly findIconSize: number | undefined;
  readonly chapterItem: string;
  readonly chapterFind: string;
}

export interface SearchLook {
  readonly heading: string;
  readonly title: string;
  readonly line: string;
  readonly mark: string;
  readonly selectsOnClick: boolean;
  readonly isListbox: boolean;
  readonly focusesResults: boolean;
  readonly keepsPick: boolean;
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
const ANDROID_MARK = "rounded-none bg-transparent font-medium text-foreground";

export const TODAYS_SEARCH_LOOK: SearchLook = {
  heading: "font-semibold",
  title: "truncate text-lead font-semibold large:text-small",
  line: "text-caption text-muted",
  mark: TODAYS_MARK,
  selectsOnClick: false,
  isListbox: true,
  focusesResults: false,
  keepsPick: false,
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

const IOS_PHONE_SEARCH_LOOK: SearchLook = {
  ...NATIVE_SEARCH_LOOK,
  heading: GROUPED_GROUP_LOOK.heading,
  title: `line-clamp-2 ${ROW_TITLE_TYPE}`,
  section: "flex flex-col",
  grid: `row-rules grid-cols-1 overflow-hidden [--native-spacing-row-rule-start:var(--spacing-result-text-start)] ${GROUP_PLATE}`,
  cover: "box-border! shrink-0 rounded-result-cover inline-result-cover-phone",
  result:
    "flex cursor-default items-center min-inline-none has-data-picked:bg-native-row-selected has-data-picked:[--secondary-text:var(--native-color-on-row-selected-muted)] has-data-picked:[--accent-ink:color-mix(in_oklab,var(--native-color-on-button-link)_75%,var(--foreground))]",
  words: "",
};

const ANDROID_COVER_OPENS = `flex flex-1 flex-col items-stretch gap-sm self-stretch rounded-cover text-start min-inline-none active:bg-accent-soft ${ROW_FOCUS_RING}`;

const IOS_PHONE_OPENS = `flex flex-1 items-center gap-native-row-gap self-stretch ps-native-row-start py-native-row-block text-start min-block-native-row-two min-inline-none active:bg-native-row-selected active:[--secondary-text:var(--native-color-on-row-selected-muted)] ${ROW_FOCUS_RING}`;

const LISTED_OPENS = `flex flex-1 items-center gap-md self-stretch rounded-card text-start min-inline-none active:bg-accent-soft large:flex-col large:items-stretch large:gap-sm large:rounded-cover ${ROW_FOCUS_RING}`;

const NOT_CONNECTED_RESULT: NotConnectedResultLook = {
  opens: LISTED_OPENS,
  cover: "opacity-45",
  title: "text-muted",
  mark: "",
  line: "flex flex-wrap items-center gap-sm",
  tag: "ms-auto max-inline-full shrink whitespace-normal",
  findButton: "text-muted",
  findIconSize: undefined,
  chapterItem: "",
  chapterFind: "",
};

export const ANDROID_PHONE_ICON_BUTTON_STATES =
  "not-disabled:hover:before:bg-transparent not-disabled:active:before:bg-transparent hover:tint-hover active:tint-pressed";

const ANDROID_PHONE_FIND_BUTTON =
  "relative text-muted block-native-button inline-native-button before:absolute before:inset-e-none before:block-touch-target before:inline-touch-target";

const ANDROID_PHONE_FIND = `${ANDROID_PHONE_FIND_BUTTON} -me-lg`;

const ANDROID_NOT_CONNECTED_RESULT: NotConnectedResultLook = {
  ...NOT_CONNECTED_RESULT,
  mark: "text-foreground",
};

const ANDROID_PHONE_NOT_CONNECTED_RESULT: NotConnectedResultLook = {
  ...ANDROID_NOT_CONNECTED_RESULT,
  opens: `flex flex-1 items-start gap-lg self-stretch -ms-lg -my-md ps-lg py-md pe-xl text-start min-inline-none active:bg-accent-soft ${ROW_FOCUS_RING}`,
  findButton: `self-start -mbs-md before:inset-bs-none ${ANDROID_PHONE_FIND} ${ANDROID_PHONE_ICON_BUTTON_STATES}`,
  chapterItem: "gap-lg",
  chapterFind: `${ANDROID_PHONE_FIND_BUTTON} ${ANDROID_PHONE_ICON_BUTTON_STATES}`,
};

export const ANDROID_SEARCH_LOOK: SearchLook = {
  ...NATIVE_SEARCH_LOOK,
  title:
    "line-clamp-2 text-native-row-title/native-row-title font-native-row-title tracking-native-row-title",
  mark: ANDROID_MARK,
  isListbox: false,
  opens: `flex flex-1 items-start gap-lg self-stretch -mx-lg -my-md ps-lg pe-xl py-md text-start min-inline-none active:bg-accent-soft ${ROW_FOCUS_RING}`,
  heading: `pbs-lg pbe-sm ${ANDROID_SUBHEADING}`,
  section: "flex flex-col pbe-md",
  grid: "-ms-page-start -me-page-end grid-cols-1",
  cover: ANDROID_LIST_COVER,
  result: "flex cursor-default items-start gap-lg px-lg py-md min-inline-none",
  words: "gap-none",
  notConnected: ANDROID_PHONE_NOT_CONNECTED_RESULT,
};

/** The phone's rows inside a wide window's margins, their covers in line with the headings. */
const ANDROID_WIDE_ROWS_LOOK: SearchLook = {
  ...ANDROID_SEARCH_LOOK,
  focusesResults: true,
  grid: "-mx-lg grid-cols-1",
};

const ANDROID_COVERS_LOOK: SearchLook = {
  ...ANDROID_SEARCH_LOOK,
  focusesResults: true,
  title:
    "line-clamp-2 text-native-tile-title/native-tile-title font-native-tile-title tracking-native-tile-title",
  line: "text-native-tile-meta/native-tile-meta font-native-tile-meta tracking-native-tile-meta text-muted",
  grid: "covers-gap-xl covers-row-gap-cover-row-wide",
  cover: "box-border! rounded-list-cover border-0! inline-full",
  result: "flex cursor-default flex-col items-stretch gap-sm min-inline-none",
  opens: ANDROID_COVER_OPENS,
  words: "gap-xs",
  notConnected: { ...ANDROID_NOT_CONNECTED_RESULT, opens: ANDROID_COVER_OPENS },
};

const APPLE_OPENS = `${LISTED_OPENS} data-picked:bg-accent-soft large:data-picked:bg-transparent large:data-picked:outline-2 large:data-picked:outline-offset-4 large:data-picked:outline-accent`;

const APPLE_NOT_CONNECTED_RESULT: NotConnectedResultLook = {
  ...NOT_CONNECTED_RESULT,
  opens: APPLE_OPENS,
  title: "",
  findButton: "text-accent block-native-target inline-native-target",
  findIconSize: 17,
};

const APPLE_RESULTS = {
  isListbox: false,
  focusesResults: true,
  keepsPick: true,
  opens: APPLE_OPENS,
  notConnected: APPLE_NOT_CONNECTED_RESULT,
} as const;

export const IPHONE_SEARCH_LOOK: SearchLook = {
  ...IOS_PHONE_SEARCH_LOOK,
  ...APPLE_RESULTS,
  opens: `${IOS_PHONE_OPENS} pe-native-row-end`,
  notConnected: {
    ...APPLE_NOT_CONNECTED_RESULT,
    opens: `${IOS_PHONE_OPENS} pe-[calc(var(--native-spacing-row-end)/var(--text-scale))]`,
    findButton: `${APPLE_NOT_CONNECTED_RESULT.findButton} transition-none ps-[calc(var(--native-spacing-target)-var(--native-spacing-button))] before:block-native-button before:inline-native-button`,
    tag: `${NOT_CONNECTED_RESULT.tag} [--background:var(--native-color-group)]`,
  },
};

export const IPAD_SEARCH_LOOK: SearchLook = {
  ...TODAYS_SEARCH_LOOK,
  ...APPLE_RESULTS,
};

function androidSearchLook(width: WidthClass, isLarge: boolean): SearchLook {
  if (width === "compact") {
    return ANDROID_SEARCH_LOOK;
  }
  return isLarge ? ANDROID_COVERS_LOOK : ANDROID_WIDE_ROWS_LOOK;
}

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
  width: WidthClass,
  isLarge: boolean,
): SearchLook {
  if (platform === "macos") {
    return MACOS_SEARCH_LOOK;
  }
  if (platform === "android") {
    return androidSearchLook(width, isLarge);
  }
  if (platform === "ios") {
    return phoneOf(platform, width) === "ios"
      ? IPHONE_SEARCH_LOOK
      : IPAD_SEARCH_LOOK;
  }
  return TODAYS_SEARCH_LOOK;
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
  readonly soonRow: string | undefined;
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
  "flex items-center rounded-full bg-native-button-outline font-mono px-md text-native-button/native-button font-native-button tracking-native-button min-block-native-segment";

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
  soonRow: undefined,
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
  soonRow: "opacity-38",
  lead: "flex shrink-0 items-center justify-center text-muted inline-native-row-lead",
  note: "text-detail text-muted",
  iconSize: 20,
  filterSection: "flex flex-col",
  example: `px-lg mbe-sm ${GROUPED_FOOTNOTE_TYPE}`,
  filters: "flex flex-wrap gap-sm px-lg",
  word: `${NATIVE_WORD} text-foreground`,
  soonWord: `${NATIVE_WORD} text-muted`,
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
  soonRow: undefined,
  lead: "flex shrink-0 items-center justify-center text-muted",
  note: "text-native-label-small/native-label-small font-native-label-small tracking-native-label-small text-muted",
  iconSize: 24,
  filterSection: "flex flex-col",
  example: `${ROW_SUBTITLE_MUTED_TYPE} pbs-xs pbe-sm`,
  filters: "flex flex-wrap gap-sm pbe-sm",
  word: `${ANDROID_WORD_BOX} text-foreground`,
  soonWord: `${ANDROID_WORD_BOX} text-muted`,
};

/** The phone's start of a search inside a wide window's margins, its rows' words in line with the headings. */
const ANDROID_WIDE_START_LOOK: StartLook = {
  ...ANDROID_START_LOOK,
  head: "flex items-center justify-between gap-sm",
  rows: "-mx-lg flex flex-col",
  filters: "flex flex-wrap gap-sm",
};

export function startLook(
  isNative: boolean,
  android?: "phone" | "wide",
): StartLook {
  if (android !== undefined) {
    return android === "phone" ? ANDROID_START_LOOK : ANDROID_WIDE_START_LOOK;
  }
  return isNative ? NATIVE_START_LOOK : TODAYS_START_LOOK;
}

/** An iPhone's search field floats beside the tab it was opened from, both over the bottom of the page. */
export const IOS_SEARCH = {
  bar: "ios:max-medium:fixed ios:max-medium:inset-s-native-search-bar-start ios:max-medium:inset-e-native-bottom-bar-end ios:max-medium:inset-be-floating-lift ios:max-medium:z-tab-bar",
  field: `ios:max-medium:min-inline-none ios:max-medium:gap-native-search-field-gap ios:max-medium:block-native-toolbar-button ios:max-medium:focus-within:focus-ring ${FLOATING_GLASS}`,
  icon: "ios:max-medium:block-native-icon ios:max-medium:inline-native-icon",
  input:
    "ios:max-medium:self-stretch ios:max-medium:text-native-search-field/native-search-field ios:max-medium:font-native-search-field ios:max-medium:tracking-native-search-field",
} as const;

export type FilterPlace = "token" | "field" | "row";

export const ANDROID_SEARCH_VIEW = {
  ground:
    "-ms-page-start -me-page-end isolate shrink-0 -mbs-page-top -mbe-xl bg-native-search-view ps-page-start pe-page-end pbs-safe-top before:fixed before:inset-none before:-z-10 before:bg-native-search-view min-block-dvh",
  results: "pbe-safe-bottom",
  bar: "-ms-page-start -me-page-end shrink-0 overflow-x-clip border-be border-native-button-outline-edge px-sm min-block-native-search-view-bar",
  field:
    "flex-1 gap-md rounded-none border-0 bg-transparent px-xs shadow-none block-auto min-inline-none min-block-none",
  back: "relative block-native-button inline-native-button before:absolute before:block-touch-target before:inline-touch-target",
  clear: "relative shrink-0 text-muted block-touch-target inline-touch-target",
  clearAtEdge:
    "relative shrink-0 text-muted -me-sm block-touch-target inline-touch-target",
  narrowed: "mbe-md text-native-row-subtitle text-muted",
} as const;
