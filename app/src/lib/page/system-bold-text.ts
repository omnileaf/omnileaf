import { Channel } from "@tauri-apps/api/core";

import { boldTextChoice } from "#lib/accessibility/bold-text-choice.svelte.ts";
import { commands, type Platform } from "#lib/ipc/bindings.ts";

import { followSetting, type WatchSetting } from "./android-setting.ts";
import { isPointer } from "./platform.ts";

const watchWithCommand: WatchSetting<boolean> = (onChange) =>
  commands.watchSystemBoldText(new Channel(onChange));

export async function followSystemBoldText(
  platform: Platform,
  watch: WatchSetting<boolean> = watchWithCommand,
  choice = boldTextChoice,
): Promise<void> {
  if (isPointer(platform)) {
    return;
  }
  await followSetting(watch, (isBold) => {
    choice.followSystem(isBold);
  });
}
