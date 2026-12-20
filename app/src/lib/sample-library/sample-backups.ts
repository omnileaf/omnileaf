import type { AutomaticBackups, BackupStatus } from "../ipc/bindings.ts";

export const DEFAULT_AUTOMATIC_BACKUPS: AutomaticBackups = {
  on: true,
  every: "day",
  keep: "seven",
};

/** Automatic backups as a library that has never backed up reports them. */
export function automaticBackupsWith(settings: AutomaticBackups): BackupStatus {
  return {
    settings,
    lastBackup: null,
    failure: null,
    late: false,
    folderUnavailableSinceMs: null,
    historyLeftOut: null,
  };
}
