import { CircleCheck } from "@lucide/svelte";

import type {
  AutomaticBackups,
  BackupStatus,
  commands,
  FoldersToLink,
  RecentBackup,
} from "#lib/ipc/bindings.ts";
import { failureNotice, MAY_LAPSE } from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

export type BackupsCommands = Pick<
  typeof commands,
  | "automaticBackups"
  | "changeAutomaticBackups"
  | "backUpNow"
  | "recentBackups"
  | "foldersToLink"
  | "putOffLinkingFolders"
>;

const NO_FOLDERS: FoldersToLink = { folders: [], putOff: false };

/** What Settings › Backups shows, read from the automatic record, with Back up now and the automatic settings. */
export class BackupsPage {
  status: BackupStatus | undefined = $state.raw();
  recent: readonly RecentBackup[] = $state.raw([]);
  foldersToLink: FoldersToLink = $state.raw(NO_FOLDERS);
  isBackingUp = $state(false);
  #shownFailure: Notice | undefined;

  constructor(
    private readonly backups: BackupsCommands,
    private readonly notices: () => Pick<Notices, "show" | "withdraw">,
    private readonly onRead: () => void = () => undefined,
  ) {}

  get linksFolders(): boolean {
    return !this.foldersToLink.putOff && this.foldersToLink.folders.length > 0;
  }

  async load(): Promise<void> {
    const [status, recent, folders] = await Promise.all([
      this.backups.automaticBackups(),
      this.backups.recentBackups(),
      this.backups.foldersToLink(),
    ]);
    if (status.status === "ok") {
      this.status = status.data;
    }
    if (recent.status === "ok") {
      this.recent = recent.data;
    }
    if (folders.status === "ok") {
      this.foldersToLink = folders.data;
    }
    this.onRead();
  }

  async readFoldersToLink(): Promise<void> {
    const folders = await this.backups.foldersToLink();
    if (folders.status === "ok") {
      this.foldersToLink = folders.data;
    }
  }

  async change(settings: AutomaticBackups): Promise<void> {
    const before = this.status;
    if (before !== undefined) {
      this.status = { ...before, settings };
    }
    const changed = await this.backups.changeAutomaticBackups(settings);
    if (changed.status === "ok") {
      this.status = changed.data;
      this.onRead();
    } else {
      this.status = before;
    }
  }

  async backUpNow(): Promise<void> {
    if (this.isBackingUp) {
      return;
    }
    this.#withdrawFailure();
    this.isBackingUp = true;
    try {
      const made = await this.backups.backUpNow();
      if (made.status === "error") {
        this.#fail(m.backups_backup_failed(), true);
        return;
      }
      switch (made.data.kind) {
        case "written":
          this.notices().show({
            tone: "plain",
            icon: CircleCheck,
            title: m.backups_backed_up(),
          });
          break;
        case "nothingToBackUp":
          this.notices().show({
            tone: "plain",
            icon: CircleCheck,
            title: m.backups_nothing_to_back_up(),
          });
          break;
        case "failed":
          if (made.data.failure === "outOfSpace") {
            this.#fail(m.backups_out_of_space(), false);
          } else {
            this.#fail(m.backups_backup_failed(), true);
          }
          break;
      }
    } finally {
      this.isBackingUp = false;
    }
    await this.load();
  }

  async putOffLinking(): Promise<void> {
    this.foldersToLink = { ...this.foldersToLink, putOff: true };
    await this.backups.putOffLinkingFolders();
  }

  #fail(title: string, offersRetry: boolean): void {
    this.#shownFailure = offersRetry
      ? {
          ...failureNotice(title),
          action: {
            label: m.backups_try_again(),
            run: () => {
              void this.backUpNow();
            },
          },
        }
      : failureNotice(title, MAY_LAPSE);
    this.notices().show(this.#shownFailure);
  }

  #withdrawFailure(): void {
    if (this.#shownFailure !== undefined) {
      this.notices().withdraw(this.#shownFailure);
      this.#shownFailure = undefined;
    }
  }
}
