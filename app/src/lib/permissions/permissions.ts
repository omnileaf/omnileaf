import {
  type AppInfo,
  commands,
  type NotificationAccess,
  type Platform,
} from "#lib/ipc/bindings.ts";
import { readFolderList } from "#lib/library/library-folders.svelte.ts";
import { m } from "#lib/paraglide/messages.js";

export type PermissionState = "allowed" | "notAsked" | "notAllowed";

export interface PermissionRowWords {
  readonly description: string;
  readonly state: PermissionState | undefined;
}

export type LinkedFolderCount = number | undefined;

const SYSTEM_SETTINGS_LABELS = {
  android: m.permissions_open_android,
  ios: m.permissions_open_ios,
  macos: m.permissions_open_macos,
  windows: m.permissions_open_windows,
  linux: undefined,
} satisfies Record<Platform, (() => string) | undefined>;

export async function linkedFolderCount(): Promise<LinkedFolderCount> {
  const folders = await readFolderList(commands.libraryFolders);
  return folders.kind === "loaded" ? folders.linked.length : undefined;
}

export function permissionsSummary(count: LinkedFolderCount): string {
  if (count === undefined) {
    return "";
  }
  return count > 0
    ? m.permissions_summary_folders_allowed()
    : m.permissions_summary_nothing_asked();
}

export function foldersState(
  count: LinkedFolderCount,
): PermissionState | undefined {
  if (count === undefined) {
    return undefined;
  }
  return count > 0 ? "allowed" : "notAsked";
}

export function foldersDescription(
  count: LinkedFolderCount,
): string | undefined {
  if (count === undefined) {
    return undefined;
  }
  return count > 0
    ? m.settings_folder_count({ count })
    : m.permissions_folders_none();
}

export function systemSettingsLabel(platform: Platform): string | undefined {
  return SYSTEM_SETTINGS_LABELS[platform]?.();
}

/** What the app shows notifications for on this platform, and how the system stands on them where it was asked. */
export function notificationsRow(
  {
    platform,
    checksForUpdates,
  }: Pick<AppInfo, "platform" | "checksForUpdates">,
  access: NotificationAccess | undefined,
): PermissionRowWords {
  if (platform !== "android") {
    return {
      description: m.permissions_notifications_help(),
      state: "notAsked",
    };
  }
  return {
    description: checksForUpdates
      ? m.permissions_notifications_updates_help()
      : m.permissions_notifications_backups_help(),
    state: access,
  };
}
