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
import { ANDROID_LIST_COVER } from "#lib/library/list-row-look.ts";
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

export interface HistoryEntryLook {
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
  readonly bookRow: string;
  readonly bookLink: string;
  readonly bookIcon: string;
  readonly bookIconSize: number;
}

const TODAYS_COVER = "rounded-history-cover inline-history-cover";
const TODAYS_COVER_SKELETON = `${TODAYS_COVER} block-history-cover`;

const TODAYS_LOOK: HistoryEntryLook = {
  row: "gap-xs",
  link: "",
  coverGap: "gap-md",
  words: "gap-2xs",
  title: `line-clamp-2 text-small font-semibold ${IOS_ROW_TITLE_TYPE}`,
  line: `text-detail text-muted tabular-nums ${IOS_ROW_SUBTITLE_TYPE}`,
  opensMenu: false,
  menuButton: "hidden large:flex",
  bar: "block-progress-compact inline-history-bar",
  barTrack: "split",
  cover: TODAYS_COVER,
  coverSkeleton: TODAYS_COVER_SKELETON,
  showsFinishedBar: true,
  opensLatest: false,
  bookTitle: "",
  books: "",
  bookRow: "",
  bookLink: "",
  bookIcon: "",
  bookIconSize: 20,
};

const ANDROID_ROW_BUTTON = `flex me-xs text-muted block-native-button inline-native-button before:block-touch-target before:inline-touch-target ${ANDROID_PHONE_ICON_BUTTON_STATES}`;

const ANDROID_LOOK: HistoryEntryLook = {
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

const HISTORY_ENTRY_LOOKS = {
  android: ANDROID_LOOK,
  ios: TODAYS_LOOK,
  linux: TODAYS_LOOK,
  macos: TODAYS_LOOK,
  windows: TODAYS_LOOK,
} satisfies Record<Platform, HistoryEntryLook>;

export const OTHER_BOOKS_BUTTON = `${ANDROID_ROW_BUTTON} shrink-0`;

export function historyEntryLook(
  platform: Platform,
  isTablet = false,
): HistoryEntryLook {
  return platform === "android" && isTablet
    ? ANDROID_TABLET_LOOK
    : HISTORY_ENTRY_LOOKS[platform];
}
