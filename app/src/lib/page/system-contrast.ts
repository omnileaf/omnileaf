import { Channel } from "@tauri-apps/api/core";

import {
  commands,
  type Platform,
  type SystemContrast,
} from "#lib/ipc/bindings.ts";

import { followsAndroidSettings } from "./android-setting.ts";
import { contrastChoice } from "./contrast-choice.svelte.ts";

const IOS_INCREASE_CONTRAST = "(prefers-contrast: more)";

type WatchContrast = (
  onChange: (contrast: SystemContrast) => void,
) => Promise<unknown>;

function watchWithCommand(
  onChange: (contrast: SystemContrast) => void,
): Promise<unknown> {
  return commands.watchSystemContrast(new Channel(onChange));
}

function followIncreaseContrast(): void {
  const increased = window.matchMedia(IOS_INCREASE_CONTRAST);
  const follow = (): void => {
    contrastChoice.followSystem(increased.matches ? "high" : "standard");
  };
  follow();
  increased.addEventListener("change", follow);
}

export function followSystemContrast(
  platform: Platform,
  watch: WatchContrast = watchWithCommand,
): void {
  if (platform === "ios") {
    followIncreaseContrast();
    return;
  }
  if (!followsAndroidSettings(platform)) {
    return;
  }
  void watch((contrast) => {
    contrastChoice.followSystem(contrast);
  });
}
