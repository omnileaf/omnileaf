import type {
  SheetBackdrop,
  SheetGround,
} from "#lib/components/ui/drawer/sheet.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf, type PhonePlatform } from "#lib/page/platform.ts";
import { ANDROID_SHEET_INLINE } from "#lib/settings/android-flush-look.ts";

/** Equal columns while the longest word fits a quarter of the row, and a row that scrolls sideways once the words no longer fit it at all. */
const TAB_COLUMNS =
  "mx-lg grid grid-flow-col auto-cols-[minmax(max-content,1fr)] scrollbar-none touch-pan-x overflow-x-auto";

/** With the touch target the sheet already keeps in view, this shows the whole first row at the low stop. */
const FIRST_ROW_REST = "pbs-sheet-first-row-rest";

/** Adds the gap an iPhone leaves above the card its first row stands in. */
const FIRST_CARD_REST = "pbs-sheet-first-card-rest";

export interface ReadingSettingsTabsLook {
  readonly list: string;
  readonly trigger: string;
  readonly words?: string;
  /** Whether a row too short for its tabs ends partway through one, to show it scrolls. */
  readonly peeks?: boolean;
}

export interface ReadingSettingsSheetLook {
  readonly backdrop: SheetBackdrop;
  readonly header: string;
  readonly title: string;
  readonly body: string;
  readonly list: string;
  readonly height?: string;
  readonly handle?: string;
  readonly listMinimum?: string;
  /** Overrides `body`'s sides where the rows stand in cards of their own. */
  readonly inset?: string;
  readonly surface: string;
  readonly ground?: SheetGround;
  readonly top?: string;
  readonly phone?: PhonePlatform;
  readonly tabs?: ReadingSettingsTabsLook;
}

const TODAYS_LOOK: ReadingSettingsSheetLook = {
  backdrop: "dimmed",
  header: "flex items-center gap-sm px-sheet-inline pbs-sheet-gap",
  title: "flex-1 text-body font-semibold",
  body: "px-sheet-inline",
  list: "pbs-md",
  height: "max-block-reader-settings-drawer",
  surface: "",
};

const IPHONE_TITLE =
  "col-start-2 text-center wrap-anywhere text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title";

const PHONE_LOOKS: Readonly<Record<PhonePlatform, ReadingSettingsSheetLook>> = {
  android: {
    phone: "android",
    backdrop: "clear",
    handle: "absolute inset-bs-none pbs-reader-sheet-grip",
    header: "flex items-center ps-lg pe-sm pbs-md",
    title: "flex-1 text-title font-semibold",
    body: ANDROID_SHEET_INLINE,
    list: "",
    listMinimum: FIRST_ROW_REST,
    height: "keyboard-shown:min-block-reader-sheet",
    surface: "shadow-android-level-1",
    tabs: {
      list: TAB_COLUMNS,
      trigger:
        "px-[calc(min(0.5em,var(--spacing-sm))+var(--tab-room,0px))] min-inline-native-target aria-selected:after:inset-x-none aria-selected:after:block-2xs aria-selected:after:rounded-none aria-selected:font-semibold",
      words: "room-for-semibold-label",
      peeks: true,
    },
  },
  ios: {
    phone: "ios",
    backdrop: "clear",
    header: "grid grid-cols-reader-sheet-header items-center gap-x-xs px-lg",
    title: `${IPHONE_TITLE} py-reader-sheet-title`,
    body: TODAYS_LOOK.body,
    list: TODAYS_LOOK.list,
    surface: "",
    ground: "grouped",
    handle: "absolute inset-bs-none",
    top: "pbs-lg",
    inset: "ios:px-lg ios:pbs-sm",
    listMinimum: FIRST_CARD_REST,
    tabs: {
      list: TAB_COLUMNS,
      trigger: "px-sm text-label min-block-native-target",
    },
  },
};

export function readingSettingsSheetLook(
  platform: Platform,
  width: WidthClass,
): ReadingSettingsSheetLook {
  const phone = phoneOf(platform, width);
  return phone === undefined ? TODAYS_LOOK : PHONE_LOOKS[phone];
}

export interface AutoScrollSpeedSheetLook extends ReadingSettingsSheetLook {
  readonly end: string;
}

/** The speed sheet has no tabs, so its title keeps no room for Done and on an Android phone follows the handle in the flow and its rows start closer to the title. */
export function autoScrollSpeedSheetLook(
  platform: Platform,
  width: WidthClass,
): AutoScrollSpeedSheetLook {
  const look = readingSettingsSheetLook(platform, width);
  return look.phone === "android"
    ? {
        ...look,
        header: "flex items-center ps-lg pe-sm",
        list: "pbs-speed-sheet-start",
        end: "pbe-speed-sheet-end",
      }
    : {
        ...look,
        title: look.phone === "ios" ? IPHONE_TITLE : look.title,
        end: "pbe-sheet-bottom",
      };
}
