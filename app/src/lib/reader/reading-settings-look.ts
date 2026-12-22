import {
  SHEET_DRAG_ZONE_CLASS,
  type SheetBackdrop,
} from "#lib/components/ui/drawer/sheet.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf, type PhonePlatform } from "#lib/page/platform.ts";
import { ANDROID_SHEET_INLINE } from "#lib/settings/android-flush-look.ts";

export interface ReadingSettingsSheetLook {
  readonly backdrop: SheetBackdrop;
  readonly header: string;
  readonly title: string;
  readonly body: string;
  readonly list: string;
  readonly height?: string;
  readonly surface: string;
  readonly phone?: PhonePlatform;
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

const PHONE_LOOKS: Readonly<Record<PhonePlatform, ReadingSettingsSheetLook>> = {
  android: {
    phone: "android",
    backdrop: "clear",
    header: `flex shrink-0 ${SHEET_DRAG_ZONE_CLASS} items-center ps-lg pe-sm`,
    title: "flex-1 text-title font-semibold",
    body: ANDROID_SHEET_INLINE,
    list: "",
    surface: "shadow-android-level-1",
  },
  ios: {
    phone: "ios",
    backdrop: "clear",
    header: `grid shrink-0 ${SHEET_DRAG_ZONE_CLASS} grid-cols-4 items-center px-lg`,
    title:
      "col-span-2 col-start-2 text-center text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title",
    body: TODAYS_LOOK.body,
    list: TODAYS_LOOK.list,
    surface: "",
  },
};

export function readingSettingsSheetLook(
  platform: Platform,
  width: WidthClass,
): ReadingSettingsSheetLook {
  const phone = phoneOf(platform, width);
  return phone === undefined ? TODAYS_LOOK : PHONE_LOOKS[phone];
}
