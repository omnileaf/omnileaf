import type { Platform } from "#lib/ipc/bindings.ts";

import type { WidthClass } from "./breakpoints";

const IS_POINTER = {
  android: false,
  ios: false,
  linux: true,
  macos: true,
  windows: true,
} satisfies Record<Platform, boolean>;

export function isPointer(platform: Platform): boolean {
  return IS_POINTER[platform];
}

export function isPhone(platform: Platform, width: WidthClass): boolean {
  return !isPointer(platform) && width === "compact";
}

export function hasTopTabBar(platform: Platform, width: WidthClass): boolean {
  return platform === "ios" && width !== "compact";
}

export type PhonePlatform = Extract<Platform, "android" | "ios">;

export function phoneOf(
  platform: Platform,
  width: WidthClass,
): PhonePlatform | undefined {
  return (platform === "android" || platform === "ios") &&
    isPhone(platform, width)
    ? platform
    : undefined;
}

const USES_COMMAND_KEY = {
  android: false,
  ios: true,
  linux: false,
  macos: true,
  windows: false,
} satisfies Record<Platform, boolean>;

export function usesCommandKey(platform: Platform): boolean {
  return USES_COMMAND_KEY[platform];
}

function isPlatform(name: string | undefined): name is Platform {
  return name !== undefined && Object.hasOwn(IS_POINTER, name);
}

export function followCorePlatform(platform: Platform): void {
  document.documentElement.dataset.platform = platform;
}

export function currentPlatform(): Platform {
  const marked = document.documentElement.dataset.platform;
  return isPlatform(marked) ? marked : "linux";
}

const HAS_NATIVE_LOOK = {
  android: true,
  ios: true,
  linux: false,
  macos: false,
  windows: false,
} satisfies Record<Platform, boolean>;

export function hasNativeLook(platform: Platform): boolean {
  return HAS_NATIVE_LOOK[platform];
}

export type Interface = "desktop" | "ios" | "android";

const INTERFACES = {
  android: "android",
  ios: "ios",
  linux: "desktop",
  macos: "desktop",
  windows: "desktop",
} satisfies Record<Platform, Interface>;

export function interfaceOf(platform: Platform): Interface {
  return INTERFACES[platform];
}

const OPENS_HANDED_FILES = {
  android: true,
  ios: false,
  linux: true,
  macos: true,
  windows: true,
} satisfies Record<Platform, boolean>;

export function opensHandedFiles(platform: Platform): boolean {
  return OPENS_HANDED_FILES[platform];
}
