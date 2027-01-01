import type { IpcError, Platform } from "#lib/ipc/bindings.ts";

type Watched = Promise<
  { status: "ok"; data: null } | { status: "error"; error: IpcError }
>;

export type WatchSetting<Value> = (onChange: (value: Value) => void) => Watched;

const FOLLOWS_ANDROID_SETTINGS = {
  android: true,
  ios: false,
  linux: false,
  macos: false,
  windows: false,
} satisfies Record<Platform, boolean>;

export function followsAndroidSettings(platform: Platform): boolean {
  return FOLLOWS_ANDROID_SETTINGS[platform];
}

export async function followAndroidSetting<Value>(
  platform: Platform,
  watch: WatchSetting<Value>,
  follow: (value: Value) => void,
): Promise<void> {
  if (followsAndroidSettings(platform)) {
    await followSetting(watch, follow);
  }
}

export async function followSetting<Value>(
  watch: WatchSetting<Value>,
  follow: (value: Value) => void,
): Promise<void> {
  const watched = await watch(follow);
  if (watched.status === "error") {
    reportError(watched.error);
  }
}
