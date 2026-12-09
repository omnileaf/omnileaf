import {
  SHEET_DRAG_ZONE_CLASS,
  type SheetBackdrop,
  type SheetStops,
} from "#lib/components/ui/drawer/sheet.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";
import { ANDROID_SHEET_INLINE } from "#lib/settings/android-flush-look.ts";

export interface ReadingSettingsSheetLook {
  readonly backdrop: SheetBackdrop;
  readonly header: string;
  readonly title: string;
  readonly body: string;
  readonly list: string;
  readonly height?: string;
  readonly surface: string;
  readonly hasBadge: boolean;
  readonly hasDone: boolean;
  readonly stops?: Readonly<Record<"paged" | "longStrip", SheetStops>>;
}

const TODAYS_LOOK: ReadingSettingsSheetLook = {
  backdrop: "dimmed",
  header: "flex items-center gap-sm px-sheet-inline pbs-sheet-gap",
  title: "flex-1 text-body font-semibold",
  body: "px-sheet-inline",
  list: "pbs-md",
  height: "max-block-reader-sheet",
  surface: "",
  hasBadge: true,
  hasDone: true,
};

const MIN_ANDROID_PEEK =
  "calc(var(--native-spacing-sheet-handle-area) + var(--spacing-lg) + 2 * var(--native-spacing-target) + var(--spacing-sheet-bottom))";
const FULL_ANDROID_SHEET = "var(--native-spacing-reader-sheet)";
const PAGED_PEEK_SHARE = "628 / 844";
const STRIP_PEEK_SHARE = "452 / 844";

const ANDROID_PHONE_LOOK: ReadingSettingsSheetLook = {
  backdrop: "clear",
  header: `flex ${SHEET_DRAG_ZONE_CLASS} items-center px-lg pbe-sm`,
  title:
    "flex-1 text-native-bar-title leading-native-bar-title font-native-bar-title tracking-native-bar-title",
  body: ANDROID_SHEET_INLINE,
  list: "",
  surface: "shadow-android-level-1",
  stops: {
    paged: {
      peek: `max(${MIN_ANDROID_PEEK}, calc(100dvh * ${PAGED_PEEK_SHARE}))`,
      full: FULL_ANDROID_SHEET,
    },
    longStrip: {
      peek: `max(${MIN_ANDROID_PEEK}, calc(100dvh * ${STRIP_PEEK_SHARE}))`,
      full: FULL_ANDROID_SHEET,
    },
  },
  hasBadge: false,
  hasDone: false,
};

export function readingSettingsSheetLook(
  platform: Platform,
  width: WidthClass,
): ReadingSettingsSheetLook {
  return phoneOf(platform, width) === "android"
    ? ANDROID_PHONE_LOOK
    : TODAYS_LOOK;
}
