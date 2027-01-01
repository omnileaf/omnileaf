import type { Platform } from "#lib/ipc/bindings.ts";
import { isPhone } from "#lib/page/platform.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";

export type SectionControls =
  "countLine" | "choicesAfter" | "toolsBeside" | "heading";

export interface SectionTabsLook {
  readonly row: string;
  readonly list: string;
  readonly stack: string;
  readonly controls: SectionControls;
}

const HUGGING_LOOK: SectionTabsLook = {
  row: "flex flex-wrap items-center gap-sm",
  list: "flex-wrap max-inline-full",
  stack: "flex flex-col gap-lg",
  controls: "choicesAfter",
};

const LINUX_LOOK: SectionTabsLook = {
  ...HUGGING_LOOK,
  row: "",
  controls: "toolsBeside",
};

const ANDROID_PHONE_LOOK: SectionTabsLook = {
  row: "flex flex-col gap-md",
  list: "",
  stack: "flex flex-col gap-md",
  controls: "heading",
};

const ANDROID_TABLET_LOOK: SectionTabsLook = {
  ...ANDROID_PHONE_LOOK,
  list: "flex-wrap self-start max-inline-full",
};

const IPHONE_LOOK: SectionTabsLook = {
  row: "flex flex-col gap-label",
  list: "",
  stack: "flex flex-col gap-lg",
  controls: "countLine",
};

export function sectionTabsLook(
  platform: Platform,
  width: WidthClass,
  isTablet = false,
): SectionTabsLook {
  if (platform === "android" && isTablet) {
    return ANDROID_TABLET_LOOK;
  }
  if (platform === "linux") {
    return LINUX_LOOK;
  }
  if (!isPhone(platform, width)) {
    return HUGGING_LOOK;
  }
  if (platform === "android") {
    return ANDROID_PHONE_LOOK;
  }
  return platform === "ios" ? IPHONE_LOOK : HUGGING_LOOK;
}
