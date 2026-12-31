import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";
import { phoneOf } from "#lib/page/platform.ts";

import type { SliderLayout } from "./slider-layout.ts";

export interface ReaderPopupLook {
  readonly menu: string;
  readonly menuHeading: string;
  readonly menuRule: string;
  readonly menuNote: string;
  readonly panel: string;
  readonly panelTitle: string;
  readonly sliders: SliderLayout;
  readonly openerGap: number;
  readonly screenEdgeGap: number;
  readonly isPressedWhileOpen: boolean;
  readonly choice: string;
  readonly choiceIconSize: number;
  readonly otherChoiceIcon: string;
}

const TODAYS_LOOK: ReaderPopupLook = {
  menu: "",
  menuHeading: "px-sm py-icon-gap text-caption font-medium text-muted",
  menuRule:
    "-mx-xs my-xs border-bs border-border linux:-mx-menu-pad linux:my-menu-rule",
  menuNote: "px-sm py-icon-gap text-caption text-muted max-inline-reader-note",
  panel:
    "flex flex-col gap-md p-lg inline-reader-light android:overflow-y-auto android:max-block-(--bits-popover-content-available-height)",
  panelTitle: "text-small font-semibold",
  sliders: "panel",
  openerGap: 8,
  screenEdgeGap: 8,
  isPressedWhileOpen: false,
  choice: "flex items-center gap-sm",
  choiceIconSize: 16,
  otherChoiceIcon: "",
};

const ANDROID_TABLET_LOOK: ReaderPopupLook = {
  ...TODAYS_LOOK,
  menuHeading:
    "px-native-menu-item-inline pbs-sm pbe-xs text-caption font-medium text-muted",
  menuRule:
    "mx-native-menu-rule-inline my-native-menu-rule-block border-bs border-border",
  menuNote:
    "px-native-menu-item-inline py-sm text-caption text-muted max-inline-reader-note",
  choice: "flex items-center gap-md",
  choiceIconSize: 20,
  otherChoiceIcon: "text-muted",
};

const ANDROID_PHONE_LOOK: ReaderPopupLook = {
  ...ANDROID_TABLET_LOOK,
  menu: "inline-reader-menu",
  panel: "flex flex-col gap-lg border-0 p-lg inline-reader-light-card",
  panelTitle: FILTER_SETTING_LABEL_TYPE,
  sliders: "card",
  openerGap: 24,
  screenEdgeGap: 16,
  isPressedWhileOpen: true,
};

export function readerPopupLook(
  platform: Platform,
  width: WidthClass,
): ReaderPopupLook {
  if (platform !== "android") {
    return TODAYS_LOOK;
  }
  return phoneOf(platform, width) === "android"
    ? ANDROID_PHONE_LOOK
    : ANDROID_TABLET_LOOK;
}
