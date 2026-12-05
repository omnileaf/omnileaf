import type { Notice, Notices } from "#lib/notices/notices.ts";
import {
  browserStorage,
  readPreference,
  rememberPreference,
} from "#lib/preferences/preference-store.ts";

const RESTORED_IN_FIRST_LAUNCH = "omnileaf.backupRestoredInFirstLaunch";

export type BackupAction = "export" | "choose" | "restore";

export const backupOperation: {
  running: BackupAction | undefined;
  restored: boolean;
} = $state({ running: undefined, restored: false });

let lastNotice: Notice | undefined;

export function withdrawBackupNotice(notices: Pick<Notices, "withdraw">): void {
  if (lastNotice !== undefined) {
    notices.withdraw(lastNotice);
    lastNotice = undefined;
  }
}

export function showBackupNotice(
  notices: Pick<Notices, "show" | "withdraw">,
  notice: Notice,
): void {
  withdrawBackupNotice(notices);
  lastNotice = notice;
  notices.show(notice);
}

export function forgetRestoredBackup(): void {
  backupOperation.restored = false;
}

export function rememberRestoreInFirstLaunch(): void {
  rememberPreference(browserStorage(), RESTORED_IN_FIRST_LAUNCH, "restored");
}

export function wasRestoredInFirstLaunch(): boolean {
  return (
    readPreference(browserStorage(), RESTORED_IN_FIRST_LAUNCH) === "restored"
  );
}

export function forgetRestoreInFirstLaunch(): void {
  rememberPreference(browserStorage(), RESTORED_IN_FIRST_LAUNCH, "");
}
