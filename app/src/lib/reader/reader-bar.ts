import { cn } from "#lib/components/cn.ts";
import {
  buttonClasses,
  variantClasses,
} from "#lib/components/ui/button/looks.ts";
import { GROUPED_SHEET_GROUND } from "#lib/components/ui/drawer/sheet.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { isPhone, phoneOf } from "#lib/page/platform.ts";

import {
  usesCommandBar,
  WINDOWS_COMMAND_BUTTON,
  WINDOWS_ICON_BUTTON,
  WINDOWS_ICON_SIZE,
} from "./windows-reader-bar.ts";

const FLOATS_READER_BARS = {
  android: false,
  ios: true,
  linux: false,
  macos: false,
  windows: false,
} satisfies Record<Platform, boolean>;

export const READER_GLASS =
  "rounded-reader-glass border border-border bg-background/88 text-foreground shadow-reader-glass backdrop-blur-reader android:border-transparent android:bg-android-container android:backdrop-blur-none";

export function edgeToEdgeBarFill(material: "solid" | "seeThrough"): string {
  return material === "solid"
    ? "bg-native-top-bar-scrolled"
    : "bg-native-reader-bar-fill";
}

export function edgeToEdgeBars(areSolid: boolean): string {
  return cn(
    edgeToEdgeBarFill(areSolid ? "solid" : "seeThrough"),
    "text-foreground",
    !areSolid && "reader-bar-main-ink",
  );
}

/** An iPad's panel beside the page, on the ground its plates stand out from. */
export const IPAD_SIDE_PANEL = `absolute inset-e-reader-edge inset-bs-reader-settings-top-wide inset-be-reader-edge me-safe-end flex flex-col overflow-clip rounded-native-sheet border border-border text-foreground shadow-reader-glass inline-reader-settings ${GROUPED_SHEET_GROUND}`;

/** An Android tablet's panel beside the page, from under the top bar to the bottom of the window. */
export const READER_SIDE_PANEL =
  "absolute inset-e-none inset-bs-reader-side-panel-top inset-be-none flex flex-col border-s border-border bg-native-sheet pe-safe-end text-foreground inline-reader-side-panel keyboard-shown:inset-bs-safe-top";

/** The same panel on a phone on its side, whose bars hide while it is open. */
export const READER_FULL_HEIGHT_SIDE_PANEL = cn(
  READER_SIDE_PANEL,
  "inset-bs-none pbs-safe-top keyboard-shown:inset-bs-none",
);

export const READER_BUTTON =
  "relative flex shrink-0 items-center justify-center rounded-shadcn-control text-foreground transition-control block-reader-dense inline-reader-dense hover:bg-hover active:bg-pressed desktop:expanded:block-pointer-button desktop:expanded:inline-pointer-button android:before:absolute android:before:block-touch-target android:before:inline-touch-target";

export const READER_ICON_SIZE = 18;

const FLOATING =
  "bg-native-reader-bar-fill text-native-on-top-bar shadow-native-bar-button-lift backdrop-blur-ios";

export const READER_CAPSULE = `flex items-center rounded-full ${FLOATING}`;

/** A button that lies on the floating bars, over whatever page is under them. */
export const READER_FLOATING_BUTTON = FLOATING;

const CAPSULE_BUTTON =
  "relative flex shrink-0 items-center justify-center rounded-full transition-control block-native-target inline-native-target focus-visible:focus-ring focus-visible:-outline-offset-2 active:opacity-50 aria-pressed:bg-native-tab-pill";

const ANDROID_BAR_BUTTON = cn(
  variantClasses("plain", "regular", true, "android"),
  "text-muted",
);

export function floatsReaderBars(platform: Platform): boolean {
  return FLOATS_READER_BARS[platform];
}

export function spansReaderBars(
  platform: Platform,
  width: WidthClass,
): boolean {
  return isPhone(platform, width) && !FLOATS_READER_BARS[platform];
}

export function readerIconSize(platform: Platform): number {
  return usesCommandBar(platform) ? WINDOWS_ICON_SIZE : READER_ICON_SIZE;
}

export function readerCommandButton(
  platform: Platform,
  width: WidthClass,
): string {
  return usesCommandBar(platform)
    ? WINDOWS_COMMAND_BUTTON
    : readerButton(platform, width);
}

export function readerButton(platform: Platform, width: WidthClass): string {
  if (usesCommandBar(platform)) {
    return WINDOWS_ICON_BUTTON;
  }
  if (floatsReaderBars(platform)) {
    return CAPSULE_BUTTON;
  }
  return spansReaderBars(platform, width) ? ANDROID_BAR_BUTTON : READER_BUTTON;
}

export function readerBackLook(platform: Platform, width: WidthClass): string {
  if (usesCommandBar(platform)) {
    return WINDOWS_ICON_BUTTON;
  }
  return isPhone(platform, width) || floatsReaderBars(platform)
    ? buttonClasses("header-control", platform, { width: "compact" })
    : READER_BUTTON;
}

const ANDROID_PHONE_FOREGROUND_BACK = "my-md text-foreground";

export function foregroundBackLook(
  platform: Platform,
  width: WidthClass,
): string {
  const look = readerBackLook(platform, width);
  return phoneOf(platform, width) === "android"
    ? cn(look, ANDROID_PHONE_FOREGROUND_BACK)
    : look;
}
