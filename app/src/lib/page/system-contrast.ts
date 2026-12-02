import { Channel } from "@tauri-apps/api/core";

import {
  commands,
  type Platform,
  type SystemContrast,
} from "#lib/ipc/bindings.ts";

import { followsAndroidSettings } from "./android-setting.ts";
import { contrastChoice } from "./contrast-choice.svelte.ts";

type WatchContrast = (
  onChange: (contrast: SystemContrast) => void,
) => Promise<unknown>;

function watchWithCommand(
  onChange: (contrast: SystemContrast) => void,
): Promise<unknown> {
  return commands.watchSystemContrast(new Channel(onChange));
}

export function followSystemContrast(
  platform: Platform,
  watch: WatchContrast = watchWithCommand,
): void {
  if (!followsAndroidSettings(platform)) {
    return;
  }
  void watch((contrast) => {
    contrastChoice.followSystem(contrast);
  });
}
