import { Channel } from "@tauri-apps/api/core";

import {
  type ReducedMotion,
  reducedMotion,
} from "#lib/appearance/reduced-motion.svelte.ts";
import { commands, type Platform } from "#lib/ipc/bindings.ts";

type WatchReducedMotion = (
  onChange: (isReduced: boolean) => void,
) => ReturnType<typeof commands.watchSystemReducedMotion>;

const FOLLOWS_SYSTEM_REMOVED_ANIMATIONS = {
  android: true,
  ios: false,
  linux: false,
  macos: false,
  windows: false,
} satisfies Record<Platform, boolean>;

const watchWithCommand: WatchReducedMotion = (onChange) =>
  commands.watchSystemReducedMotion(new Channel(onChange));

export async function followSystemReducedMotion(
  platform: Platform,
  watch: WatchReducedMotion = watchWithCommand,
  motion: ReducedMotion = reducedMotion,
): Promise<void> {
  if (!FOLLOWS_SYSTEM_REMOVED_ANIMATIONS[platform]) {
    return;
  }
  const watched = await watch((isReduced) => {
    motion.followSystem(isReduced);
  });
  if (watched.status === "error") {
    reportError(watched.error);
  }
}
