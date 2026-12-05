import { invoke } from "@tauri-apps/api/core";

export interface LibraryBackupPreview {
  readonly books: number;
  readonly series: number;
  readonly bookmarks: number;
  readonly categories: number;
}

export interface ChosenLibraryBackup {
  readonly ticket: string;
  readonly preview: LibraryBackupPreview;
}

type BackupResult<Value> =
  { status: "ok"; data: Value } | { status: "error"; error: unknown };

export interface BackupCommands {
  exportLibraryBackup(): Promise<BackupResult<boolean>>;
  chooseLibraryBackup(): Promise<BackupResult<ChosenLibraryBackup | null>>;
  confirmLibraryBackupRestore(ticket: string): Promise<BackupResult<null>>;
  discardLibraryBackupRestore(ticket: string): Promise<BackupResult<null>>;
}

async function backupCommand<Value>(
  name: string,
  args?: Record<string, string>,
): Promise<BackupResult<Value>> {
  try {
    return { status: "ok", data: await invoke<Value>(name, args) };
  } catch (error: unknown) {
    return { status: "error", error };
  }
}

export const backupCommands: BackupCommands = {
  exportLibraryBackup: () => backupCommand("export_library_backup"),
  chooseLibraryBackup: () => backupCommand("choose_library_backup"),
  confirmLibraryBackupRestore: (ticket) =>
    backupCommand("confirm_library_backup_restore", { ticket }),
  discardLibraryBackupRestore: (ticket) =>
    backupCommand("discard_library_backup_restore", { ticket }),
};
