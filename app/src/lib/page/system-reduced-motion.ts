import { Channel } from "@tauri-apps/api/core";

import {
  type ReducedMotion,
  reducedMotion,
} from "#lib/appearance/reduced-motion.svelte.ts";
import { commands, type Platform } from "#lib/ipc/bindings.ts";

import { followAndroidSetting, type WatchSetting } from "./android-setting.ts";

const watchWithCommand: WatchSetting<boolean> = (onChange) =>
  commands.watchSystemReducedMotion(new Channel(onChange));

export function followSystemReducedMotion(
  platform: Platform,
  watch: WatchSetting<boolean> = watchWithCommand,
  motion: ReducedMotion = reducedMotion,
): Promise<void> {
  return followAndroidSetting(platform, watch, (isRemoved) => {
    motion.followSystem(isRemoved);
  });
}
