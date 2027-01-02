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

const ANDROID_WIDE_LOOK: SectionTabsLook = {
  ...ANDROID_PHONE_LOOK,
  list: "ms-none me-none",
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
): SectionTabsLook {
  if (platform === "android") {
    return isPhone(platform, width) ? ANDROID_PHONE_LOOK : ANDROID_WIDE_LOOK;
  }
  if (platform === "linux") {
    return LINUX_LOOK;
  }
  return platform === "ios" && isPhone(platform, width)
    ? IPHONE_LOOK
    : HUGGING_LOOK;
}
