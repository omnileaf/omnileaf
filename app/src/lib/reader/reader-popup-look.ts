import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";
import { phoneOf } from "#lib/page/platform.ts";

import type { SliderLayout } from "./slider-layout.ts";

export interface ReaderPopupLook {
  readonly menu: string;
  readonly panel: string;
  readonly panelTitle: string;
  readonly sliders: SliderLayout;
  readonly openerGap: number;
  readonly screenEdgeGap: number;
  readonly isLitWhileOpen: boolean;
  readonly choice: string;
  readonly choiceIconSize: number;
}

const TODAYS_LOOK: ReaderPopupLook = {
  menu: "",
  panel: "flex flex-col gap-md p-lg inline-reader-light",
  panelTitle: "text-small font-semibold",
  sliders: "panel",
  openerGap: 8,
  screenEdgeGap: 8,
  isLitWhileOpen: false,
  choice: "flex items-center gap-sm",
  choiceIconSize: 16,
};

const ANDROID_PHONE_LOOK: ReaderPopupLook = {
  menu: "inline-reader-menu",
  panel: "flex flex-col gap-lg border-0 p-lg inline-reader-light-card",
  panelTitle: FILTER_SETTING_LABEL_TYPE,
  sliders: "card",
  openerGap: 24,
  screenEdgeGap: 16,
  isLitWhileOpen: true,
  choice: "flex items-center gap-md",
  choiceIconSize: 20,
};

export function readerPopupLook(
  platform: Platform,
  width: WidthClass,
): ReaderPopupLook {
  return phoneOf(platform, width) === "android"
    ? ANDROID_PHONE_LOOK
    : TODAYS_LOOK;
}
