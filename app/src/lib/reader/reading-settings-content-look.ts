import { ROW_SUBTITLE_MUTED_TYPE } from "#lib/components/ui/item/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";
import { ANDROID_LIST_HEADING } from "#lib/settings/android-flush-look.ts";

import type { SliderLayout } from "./slider-layout.ts";
import type { SettingChoiceControl } from "./setting-choice-control.ts";
import {
  ANDROID_SHEET_SWITCH_ROW,
  type SheetSwitchRowLook,
  TODAYS_SWITCH_ROW,
} from "./sheet-switch-row-look.ts";

export interface ReadingSettingsContentLook {
  readonly control: SettingChoiceControl;
  readonly modeField: ModeField;
  readonly stripModeField: ModeField;
  readonly group: string;
  readonly section: string;
  readonly heading: string;
  readonly helper: string;
  readonly pagedNote: string;
  readonly firstRow: string;
  readonly firstChoice: string;
  readonly firstSession: string;
  readonly smartFeatures: string;
  readonly smartFeaturesSize: "small" | "flat";
  readonly switchRow: SheetSwitchRowLook;
  readonly sliders: SliderLayout;
}

export type ModeField = "beside" | "outlined" | "row";

const SECTION = "flex flex-col border-be-0";

const TODAYS_LOOK: ReadingSettingsContentLook = {
  control: "toggle",
  modeField: "beside",
  stripModeField: "beside",
  group: "flex flex-col divide-y divide-border",
  section: `${SECTION} pbs-xl`,
  heading: "text-small font-semibold",
  helper: "text-caption text-muted",
  pagedNote: "text-caption text-muted",
  firstRow: "",
  firstChoice: "",
  firstSession: "-mbs-sm",
  smartFeatures: "pbs-xl",
  smartFeaturesSize: "small",
  switchRow: TODAYS_SWITCH_ROW,
  sliders: "beside",
};

const ANDROID_PHONE_LOOK: ReadingSettingsContentLook = {
  control: "pills",
  modeField: "outlined",
  stripModeField: "row",
  group: "flex flex-col",
  section: SECTION,
  heading: ANDROID_LIST_HEADING,
  helper: ROW_SUBTITLE_MUTED_TYPE,
  pagedNote:
    "text-native-group-footer/native-group-footer tracking-native-group-footer text-muted",
  firstRow: "text-native-group-footer/native-group-footer pbs-[0.5lh]",
  firstChoice: "pbs-none",
  firstSession: "-mbs-xl",
  smartFeatures: "",
  smartFeaturesSize: "flat",
  switchRow: ANDROID_SHEET_SWITCH_ROW,
  sliders: "above",
};

const ANDROID_WIDE_LOOK: ReadingSettingsContentLook = {
  ...TODAYS_LOOK,
  stripModeField: "row",
};

export function readingSettingsContentLook(
  platform: Platform,
  width: WidthClass,
): ReadingSettingsContentLook {
  if (platform !== "android") {
    return TODAYS_LOOK;
  }
  return phoneOf(platform, width) === "android"
    ? ANDROID_PHONE_LOOK
    : ANDROID_WIDE_LOOK;
}
