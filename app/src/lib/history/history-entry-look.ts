import {
  IOS_ROW_SUBTITLE_TYPE,
  IOS_ROW_TITLE_TYPE,
  ROW_SUBTITLE_TYPE,
  ROW_TITLE_TYPE,
} from "#lib/components/ui/item/looks.ts";
import { ANDROID_PHONE_OPEN_MENU_BUTTON } from "#lib/components/ui/button/android-button.ts";
import type { NativeTrack } from "#lib/components/ui/progress/index.ts";
import type { LookOf, SeriesLook } from "#lib/library/series-look.ts";
import type { HistoryEntry, Platform } from "#lib/ipc/bindings.ts";
import { GROUPED_GROUP_LOOK } from "#lib/library/group-look.ts";
import { ANDROID_LIST_COVER } from "#lib/library/list-row-look.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";
import { GROUP_PLATE } from "#lib/page/plates.ts";
import { ANDROID_PHONE_ICON_BUTTON_STATES } from "#lib/search/search-look.ts";

export const ENTRY_WORDS = "flex flex-1 flex-col min-inline-none";

export const ENTRY_LINK =
  "flex flex-1 items-center rounded-control py-xs ps-xs min-inline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent android:ps-none";

export function historySeriesLook(
  entry: HistoryEntry,
  lookOf: LookOf,
): SeriesLook {
  return lookOf(
    {
      id: entry.series,
      localNumber: entry.seriesNumber,
      title: entry.seriesTitle,
      cover: entry.cover,
    },
    `book:${entry.book}`,
  );
}

export interface HistoryDaysLook {
  readonly days: string;
  readonly head: string;
  readonly heading: string;
  readonly showsTotal: boolean;
  readonly list: string;
}

export interface HistoryEntryLook {
  readonly day: HistoryDaysLook;
  readonly item: string;
  readonly row: string;
  readonly link: string;
  readonly coverGap: string;
  readonly words: string;
  readonly title: string;
  readonly line: string;
  readonly opensMenu: boolean;
  readonly menuButton: string;
  readonly bar: string;
  readonly barTrack: NativeTrack;
  readonly cover: string;
  readonly coverSkeleton: string;
  readonly showsFinishedBar: boolean;
  /** Whether a day's grouped series opens its latest book, with a button of its own for the others. */
  readonly opensLatest: boolean;
  readonly bookTitle: string;
  /** The box round a grouped series' books, each of which has a row of its own. */
  readonly books: string;
  readonly bookList: string;
  readonly bookRow: string;
  readonly bookLink: string;
  readonly bookIcon: string;
  readonly bookIconSize: number;
}

const TODAYS_DAYS: HistoryDaysLook = {
  days: "mbs-md flex flex-col gap-md large:mbs-lg android:max-medium:mbs-none android:max-medium:gap-none",
  head: "flex items-baseline justify-between px-xs android:px-none android:pbs-lg android:pbe-sm",
  heading: "text-small font-semibold android:font-medium android:text-muted",
  showsTotal: true,
  list: "flex flex-col large:divide-y large:divide-border",
};

const ANDROID_DAYS: HistoryDaysLook = {
  ...TODAYS_DAYS,
  showsTotal: false,
  list: "flex flex-col",
};

const TODAYS_COVER = "rounded-history-cover inline-history-cover";
const TODAYS_COVER_SKELETON = `${TODAYS_COVER} block-history-cover`;

const TODAYS_ITEM = "py-xs android:-me-sm";

const TODAYS_LOOK: HistoryEntryLook = {
  day: TODAYS_DAYS,
  item: TODAYS_ITEM,
  row: "gap-xs",
  link: "",
  coverGap: "gap-md",
  words: "gap-2xs",
  title: `line-clamp-2 text-small font-semibold ${IOS_ROW_TITLE_TYPE}`,
  line: `text-detail text-muted tabular-nums ${IOS_ROW_SUBTITLE_TYPE}`,
  opensMenu: false,
  menuButton: "hidden ios:medium:flex large:flex",
  bar: "block-progress-compact inline-history-bar",
  barTrack: "split",
  cover: TODAYS_COVER,
  coverSkeleton: TODAYS_COVER_SKELETON,
  showsFinishedBar: true,
  opensLatest: false,
  bookTitle: "",
  books: "",
  bookList: "ms-lg flex flex-col border-s border-border px-sm",
  bookRow: TODAYS_ITEM,
  bookLink: "",
  bookIcon: "",
  bookIconSize: 20,
};

const DESKTOP_LOOK: HistoryEntryLook = {
  ...TODAYS_LOOK,
  showsFinishedBar: false,
};

const ANDROID_ROW_BUTTON = `flex me-xs text-muted block-native-button inline-native-button before:block-touch-target before:inline-touch-target ${ANDROID_PHONE_ICON_BUTTON_STATES}`;

const ANDROID_LOOK: HistoryEntryLook = {
  ...TODAYS_LOOK,
  day: ANDROID_DAYS,
  row: "gap-lg",
  link: "pe-sm",
  coverGap: "gap-lg",
  words: "",
  title: `line-clamp-2 ${ROW_TITLE_TYPE}`,
  line: `text-muted tabular-nums ${ROW_SUBTITLE_TYPE}`,
  opensMenu: true,
  menuButton: `${ANDROID_ROW_BUTTON} ${ANDROID_PHONE_OPEN_MENU_BUTTON}`,
  bar: "inline-full mbs-sm",
  barTrack: "continuous",
  cover: ANDROID_LIST_COVER,
  coverSkeleton: `aspect-cover ${ANDROID_LIST_COVER}`,
  showsFinishedBar: false,
  opensLatest: true,
  bookTitle: `line-clamp-2 ${ROW_SUBTITLE_TYPE}`,
  books: "",
  bookList: "flex flex-col",
  bookRow: "border-bs border-border py-2xs ps-md",
  bookLink: "",
  bookIcon: "flex shrink-0",
  bookIconSize: 20,
};

const ANDROID_TABLET_LOOK: HistoryEntryLook = {
  ...ANDROID_LOOK,
  bookTitle: `line-clamp-2 ${ROW_TITLE_TYPE}`,
  books: "-mx-sm",
  bookRow: "border-bs border-border ps-sm min-block-history-book",
  bookLink: "self-stretch",
  bookIcon: "flex shrink-0 justify-center inline-native-list-cover",
  bookIconSize: 24,
};

const IPHONE_ROW_RULE =
  "relative after:absolute after:inset-s-history-text-start after:inset-e-none after:inset-bs-none after:bg-native-row-rule after:block-native-hairline";

const IPHONE_LOOK: HistoryEntryLook = {
  ...TODAYS_LOOK,
  day: {
    days: "mbs-xs flex flex-col gap-lg",
    head: "",
    heading: GROUPED_GROUP_LOOK.heading,
    showsTotal: false,
    list: `row-rules flex flex-col overflow-hidden [--native-spacing-row-rule-start:var(--spacing-history-text-start)] ${GROUP_PLATE}`,
  },
  item: "",
  row: "",
  link: "self-stretch rounded-none py-native-row-block ps-native-row-start pe-xs min-block-native-row-two active:bg-native-row-selected focus-visible:-outline-offset-2",
  words: "",
  title: `line-clamp-2 ${ROW_TITLE_TYPE}`,
  line: `text-muted tabular-nums ${ROW_SUBTITLE_TYPE}`,
  opensMenu: true,
  menuButton:
    "flex me-sm text-muted block-native-button inline-native-button before:block-touch-target before:inline-touch-target",
  bar: "mbs-icon-gap block-xs inline-history-bar-phone",
  cover: `${TODAYS_COVER} box-border!`,
  coverSkeleton: `aspect-cover ${TODAYS_COVER}`,
  showsFinishedBar: false,
  bookList: "flex flex-col",
  bookRow: IPHONE_ROW_RULE,
  bookLink: "ps-history-text-start min-block-native-row",
};

/** Keeps the time read each day, which the wider rows have room for. */
const IPAD_LOOK: HistoryEntryLook = {
  ...IPHONE_LOOK,
  day: {
    ...IPHONE_LOOK.day,
    head: "flex items-baseline justify-between pe-lg",
    showsTotal: true,
  },
};

const HISTORY_ENTRY_LOOKS = {
  android: ANDROID_LOOK,
  ios: IPAD_LOOK,
  linux: DESKTOP_LOOK,
  macos: DESKTOP_LOOK,
  windows: DESKTOP_LOOK,
} satisfies Record<Platform, HistoryEntryLook>;

export const OTHER_BOOKS_BUTTON = `${ANDROID_ROW_BUTTON} shrink-0`;

export function historyEntryLook(
  platform: Platform,
  width: WidthClass,
  isTablet = false,
): HistoryEntryLook {
  if (platform === "android" && isTablet) {
    return ANDROID_TABLET_LOOK;
  }
  return phoneOf(platform, width) === "ios"
    ? IPHONE_LOOK
    : HISTORY_ENTRY_LOOKS[platform];
}
