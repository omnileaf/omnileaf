import { Channel } from "@tauri-apps/api/core";

import {
  type SolidReaderBars,
  solidReaderBars,
} from "#lib/accessibility/solid-reader-bars.svelte.ts";
import { commands, type Platform } from "#lib/ipc/bindings.ts";

import { followSetting, type WatchSetting } from "./android-setting.ts";
import { followTransparency } from "./display-modes.ts";

const watchWithCommand: WatchSetting<boolean> = (onChange) =>
  commands.watchSystemReducedTransparency(new Channel(onChange));

export async function followSystemReducedTransparency(
  platform: Platform,
  watch: WatchSetting<boolean> = watchWithCommand,
  bars: SolidReaderBars = solidReaderBars,
): Promise<void> {
  if (platform !== "ios") {
    return;
  }
  await followSetting(watch, (isReduced) => {
    followTransparency(isReduced ? "reduced" : undefined);
    bars.followSystem(isReduced);
  });
}
