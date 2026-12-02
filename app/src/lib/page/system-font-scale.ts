import { Channel } from "@tauri-apps/api/core";

import {
  commands,
  type Platform,
  type TextZoomPercent,
} from "#lib/ipc/bindings.ts";

import { followAndroidSetting, type WatchSetting } from "./android-setting.ts";
import { followSystemFontScale } from "./display-modes.ts";

const PERCENT = 100;

const watchWithCommand: WatchSetting<TextZoomPercent> = (onChange) =>
  commands.watchSystemFontScale(new Channel(onChange));

export function followAndroidFontScale(
  platform: Platform,
  watch: WatchSetting<TextZoomPercent> = watchWithCommand,
): Promise<void> {
  return followAndroidSetting(platform, watch, (textZoom) => {
    followSystemFontScale(textZoom / PERCENT);
  });
}
