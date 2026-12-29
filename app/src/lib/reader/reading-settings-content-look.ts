import { ROW_SUBTITLE_MUTED_TYPE } from "#lib/components/ui/item/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf, type PhonePlatform } from "#lib/page/platform.ts";

import {
  IPHONE_SHEET_CARD,
  IPHONE_SHEET_HEADING,
  IPHONE_SHEET_SWITCH_ROW,
} from "./iphone-sheet-look.ts";
import { SHEET_ROW_HEADING, SHEET_ROW_NOTE } from "./sheet-row-look.ts";
import type { SliderLayout } from "./slider-layout.ts";
import type { SettingChoiceControl } from "./setting-choice-control.ts";
import {
  ANDROID_SHEET_SWITCH_ROW,
  type SheetSwitchRowLook,
  TODAYS_SWITCH_ROW,
} from "./sheet-switch-row-look.ts";

export interface ReadingSettingsContentLook {
  readonly control: SettingChoiceControl;
  readonly autoScrollControl: SettingChoiceControl;
  readonly modeField: ModeField;
  readonly stripModeField: ModeField;
  readonly stack: string;
  readonly group: string;
  readonly lightCard: string;
  readonly section: string;
  readonly heading: string;
  readonly helper: string;
  readonly pagedNote: string;
  readonly form: string;
  readonly firstSession: string;
  readonly isOneRun: boolean;
  readonly smartFeatures: string;
  readonly smartFeaturesSize: "small" | "flat" | "cards";
  readonly switchRow: SheetSwitchRowLook;
  readonly sliders: SliderLayout;
}

export type ModeField = "beside" | "choice" | "dialog";

const SECTION = "flex flex-col border-be-0";

const TODAYS_LOOK: ReadingSettingsContentLook = {
  control: "toggle",
  autoScrollControl: "toggle",
  modeField: "beside",
  stripModeField: "beside",
  stack: "flex flex-col divide-y divide-border",
  group: "flex flex-col divide-y divide-border",
  lightCard: "",
  section: `${SECTION} pbs-xl`,
  heading: "text-small font-semibold",
  helper: "text-caption text-muted",
  pagedNote: "text-caption text-muted",
  form: "",
  firstSession: "-mbs-sm",
  isOneRun: false,
  smartFeatures: "pbs-xl",
  smartFeaturesSize: "small",
  switchRow: TODAYS_SWITCH_ROW,
  sliders: "beside",
};

const ANDROID_PHONE_LOOK: ReadingSettingsContentLook = {
  control: "rows",
  autoScrollControl: "rows",
  modeField: "choice",
  stripModeField: "choice",
  stack: "flex flex-col",
  group: "flex flex-col",
  lightCard: "",
  section: SECTION,
  heading: SHEET_ROW_HEADING,
  helper: SHEET_ROW_NOTE,
  pagedNote: SHEET_ROW_NOTE,
  form: "pbs-lg",
  firstSession: "",
  isOneRun: true,
  smartFeatures: "",
  smartFeaturesSize: "flat",
  switchRow: ANDROID_SHEET_SWITCH_ROW,
  sliders: "atRowEnd",
};

const IPHONE_LOOK: ReadingSettingsContentLook = {
  control: "rows",
  autoScrollControl: "segments",
  modeField: "choice",
  stripModeField: "choice",
  stack: "flex flex-col gap-xl",
  group: IPHONE_SHEET_CARD,
  lightCard: `${IPHONE_SHEET_CARD} *:*:first:border-bs-0`,
  section: SECTION,
  heading: IPHONE_SHEET_HEADING,
  helper: SHEET_ROW_NOTE,
  pagedNote: SHEET_ROW_NOTE,
  form: "rounded-native-group bg-native-group p-list-row",
  firstSession: "",
  isOneRun: false,
  smartFeatures: "",
  smartFeaturesSize: "cards",
  switchRow: IPHONE_SHEET_SWITCH_ROW,
  sliders: "atRowEnd",
};

const ANDROID_WIDE_LOOK: ReadingSettingsContentLook = {
  ...TODAYS_LOOK,
  stripModeField: "dialog",
};

const PHONE_LOOKS: Readonly<Record<PhonePlatform, ReadingSettingsContentLook>> =
  { android: ANDROID_PHONE_LOOK, ios: IPHONE_LOOK };

export function readingSettingsContentLook(
  platform: Platform,
  width: WidthClass,
): ReadingSettingsContentLook {
  const phone = phoneOf(platform, width);
  if (phone !== undefined) {
    return PHONE_LOOKS[phone];
  }
  return platform === "android" ? ANDROID_WIDE_LOOK : TODAYS_LOOK;
}

export type AutoScrollSpeedLook = Pick<
  ReadingSettingsContentLook,
  "control" | "group" | "helper" | "sliders"
>;

const ANDROID_PHONE_SPEED_LOOK: AutoScrollSpeedLook = {
  control: "pills",
  group: "flex flex-col",
  helper: ROW_SUBTITLE_MUTED_TYPE,
  sliders: "above",
};

export function autoScrollSpeedLook(
  platform: Platform,
  width: WidthClass,
): AutoScrollSpeedLook {
  return phoneOf(platform, width) === "android"
    ? ANDROID_PHONE_SPEED_LOOK
    : readingSettingsContentLook(platform, width);
}
