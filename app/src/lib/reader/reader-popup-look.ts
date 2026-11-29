import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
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
}

const TODAYS_LOOK: ReaderPopupLook = {
  menu: "",
  panel: "flex flex-col gap-md p-lg inline-reader-light",
  panelTitle: "text-small font-semibold",
  sliders: "panel",
  openerGap: 8,
  screenEdgeGap: 8,
  isLitWhileOpen: false,
};

const ANDROID_PHONE_LOOK: ReaderPopupLook = {
  menu: "inline-reader-menu",
  panel: "flex flex-col gap-lg p-lg inline-reader-light-card",
  panelTitle: "text-small font-medium",
  sliders: "card",
  openerGap: 24,
  screenEdgeGap: 16,
  isLitWhileOpen: true,
};

export function readerPopupLook(
  platform: Platform,
  width: WidthClass,
): ReaderPopupLook {
  return phoneOf(platform, width) === "android"
    ? ANDROID_PHONE_LOOK
    : TODAYS_LOOK;
}
