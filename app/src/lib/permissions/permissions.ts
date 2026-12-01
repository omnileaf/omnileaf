import {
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

export function permissionsSummary(linked: LinkedFolderCount): string {
  if (linked === undefined) {
    return "";
  }
  return linked > 0
    ? m.permissions_summary_folders_allowed()
    : m.permissions_summary_nothing_asked();
}

export function foldersState(
  linked: LinkedFolderCount,
): PermissionState | undefined {
  if (linked === undefined) {
    return undefined;
  }
  return linked > 0 ? "allowed" : "notAsked";
}

export function foldersDescription(
  linked: LinkedFolderCount,
): string | undefined {
  if (linked === undefined) {
    return undefined;
  }
  return linked > 0
    ? m.settings_folder_count({ count: linked })
    : m.permissions_folders_none();
}

export function systemSettingsLabel(platform: Platform): string | undefined {
  return SYSTEM_SETTINGS_LABELS[platform]?.();
}

export function notificationsRow(
  checksForUpdates: boolean,
  access: NotificationAccess | undefined,
): PermissionRowWords {
  if (!checksForUpdates) {
    return {
      description: m.permissions_notifications_help(),
      state: "notAsked",
    };
  }
  return {
    description: m.permissions_notifications_updates_help(),
    state: access,
  };
}
