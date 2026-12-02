import { Channel } from "@tauri-apps/api/core";

import { boldTextChoice } from "#lib/accessibility/bold-text-choice.svelte.ts";
import { commands, type Platform } from "#lib/ipc/bindings.ts";

import { followAndroidSetting, type WatchSetting } from "./android-setting.ts";

const watchWithCommand: WatchSetting<boolean> = (onChange) =>
  commands.watchSystemBoldText(new Channel(onChange));

export function followSystemBoldText(
  platform: Platform,
  watch: WatchSetting<boolean> = watchWithCommand,
  choice = boldTextChoice,
): Promise<void> {
  return followAndroidSetting(platform, watch, (isBold) => {
    choice.followSystem(isBold);
  });
}
