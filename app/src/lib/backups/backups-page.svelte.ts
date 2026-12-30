import { CircleAlert, CircleCheck } from "@lucide/svelte";

import type {
  AutomaticBackups,
  BackupStatus,
  BackUpNow,
  BackupWorkOutcome,
  commands,
  FoldersToLink,
  FolderToLink,
  RecentBackup,
} from "#lib/ipc/bindings.ts";
import { noticeFolderFindFailure } from "#lib/library/folder-find-failure.ts";
import { failureNotice, MAY_LAPSE } from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { leavingTheApp } from "#lib/page/own-excursions.ts";
import { m } from "#lib/paraglide/messages.js";

import {
  isFailure,
  type PageBackupWork,
  UNFOLLOWED_WORK,
} from "./backup-work.svelte.ts";
import { outOfSpaceWords } from "./backup-words.ts";

export type BackupsCommands = Pick<
  typeof commands,
  | "automaticBackups"
  | "changeAutomaticBackups"
  | "backUpNow"
  | "chooseBackupsFolder"
  | "recentBackups"
  | "foldersToLink"
  | "putOffLinkingFolders"
>;

type AskedFolders = Pick<FoldersToLink, "folders" | "putOff">;

/** An error of the app's own, told as a backup that was not saved. */
const BROKE: BackUpNow = { kind: "failed", failure: "crashed" };

const NO_FOLDERS: AskedFolders = { folders: [], putOff: false };

/** What Settings › Backups shows, read from the automatic record, with Back up now and the automatic settings. */
export class BackupsPage {
  status: BackupStatus | undefined = $state.raw();
  recent: readonly RecentBackup[] = $state.raw([]);
  foldersToLink: AskedFolders = $state.raw(NO_FOLDERS);
  isBackingUp = $state(false);
  isChanging = $state(false);
  #isChoosingFolder = false;
  #shownFailure: Notice | undefined;
  #statusRead = 0;
  #recentRead = 0;
  #foldersRead = 0;
  #active = true;
  #leaveWork: (() => void) | undefined;
  #changing: Promise<unknown> | undefined;

  constructor(
    private readonly backups: BackupsCommands,
    private readonly notices: () => Pick<Notices, "show" | "withdraw">,
    private readonly onRead: () => void = () => undefined,
    private readonly works: PageBackupWork = UNFOLLOWED_WORK,
  ) {}

  get linksFolders(): boolean {
    return !this.foldersToLink.putOff && this.foldersToLink.folders.length > 0;
  }

  async load(): Promise<void> {
    await Promise.all([
      this.#readStatus(),
      this.#readRecent(),
      this.readFoldersToLink(),
    ]);
  }

  /** Reads the status once no change to the settings is under way, whose own answer may be older than a backup that just ended. */
  async #readStatus(): Promise<void> {
    await this.#changing;
    const read = ++this.#statusRead;
    const status = await this.backups.automaticBackups();
    if (
      this.#isActive() &&
      read === this.#statusRead &&
      !this.isChanging &&
      status.status === "ok"
    ) {
      this.status = status.data;
      this.onRead();
    }
  }

  async #readRecent(): Promise<void> {
    const read = ++this.#recentRead;
    const recent = await this.backups.recentBackups();
    if (
      this.#isActive() &&
      read === this.#recentRead &&
      recent.status === "ok"
    ) {
      this.recent = recent.data;
    }
  }

  async readFoldersToLink(): Promise<void> {
    const read = ++this.#foldersRead;
    const folders = await this.backups.foldersToLink();
    if (
      this.#isActive() &&
      read === this.#foldersRead &&
      folders.status === "ok"
    ) {
      this.foldersToLink = folders.data;
    }
  }

  restored(folders: FolderToLink[]): void {
    ++this.#foldersRead;
    this.foldersToLink = { folders, putOff: false };
    void this.#readStatus();
    void this.#readRecent();
  }

  async change(settings: Partial<AutomaticBackups>): Promise<void> {
    const before = this.status;
    if (!this.#isActive() || before === undefined || this.isChanging) {
      return;
    }
    this.isChanging = true;
    const saving = this.#save(before, settings);
    this.#changing = Promise.allSettled([saving]);
    await saving;
  }

  async #save(
    before: BackupStatus,
    settings: Partial<AutomaticBackups>,
  ): Promise<void> {
    ++this.#statusRead;
    const next = { ...before.settings, ...settings };
    const reloadsRecent = next.keep !== before.settings.keep;
    if (reloadsRecent) {
      ++this.#recentRead;
    }
    this.status = { ...before, settings: next };
    try {
      const answer = await this.backups.changeAutomaticBackups(settings);
      ++this.#statusRead;
      this.status = answer.status === "ok" ? answer.data : before;
      if (this.#isActive() && answer.status === "ok") {
        this.onRead();
      }
      if (reloadsRecent && this.#isActive()) {
        void this.#readRecent();
      }
    } finally {
      this.isChanging = false;
    }
  }

  #isActive(): boolean {
    return this.#active;
  }

  dispose(): void {
    this.#active = false;
    this.#leaveWork?.();
    this.#withdrawFailure();
  }

  /** Shows a backup begun before the page was opened as the page would show its own. */
  async resume(): Promise<void> {
    const running = this.works.unattended("backingUp");
    if (running === undefined || !this.#isActive() || this.isBackingUp) {
      return;
    }
    const following = this.works.follow(running);
    this.#leaveWork = following.leave;
    this.isBackingUp = true;
    try {
      const ended = await following.result();
      if (ended !== undefined && ended !== "letGo") {
        this.tell(ended.outcome);
      }
      if (this.#isActive()) {
        await this.#readStatus();
        void this.#readRecent();
      }
    } finally {
      this.isBackingUp = false;
    }
  }

  /** Asks for a folder for backups alone, then shows where they go and what is there; the core backs up into it at once, as work this page takes on like any other. */
  async chooseFolder(): Promise<void> {
    if (!this.#isActive() || this.#isChoosingFolder) {
      return;
    }
    this.#isChoosingFolder = true;
    try {
      const picked = await leavingTheApp(this.backups.chooseBackupsFolder)();
      if (picked.status === "error") {
        noticeFolderFindFailure(this.notices(), picked.error);
      } else if (picked.data === "readOnly") {
        this.notices().show(
          failureNotice(m.backups_folder_read_only(), MAY_LAPSE),
        );
      } else if (picked.data === "chosen" && this.#isActive()) {
        await Promise.all([this.#readStatus(), this.#readRecent()]);
      }
    } finally {
      this.#isChoosingFolder = false;
    }
  }

  async backUpNow(): Promise<void> {
    if (!this.#isActive() || this.isBackingUp || this.isChanging) {
      return;
    }
    this.#withdrawFailure();
    this.isBackingUp = true;
    const attending = this.works.attend("backingUp");
    this.#leaveWork = attending.leave;
    try {
      const outcome = await attending.ending(
        this.backups.backUpNow(),
        (made): BackupWorkOutcome =>
          made.status === "error"
            ? { kind: "broke" }
            : { kind: "backedUp", outcome: made.data },
      );
      if ((await attending.claim(isFailure(outcome))) !== "elsewhere") {
        this.tell(outcome);
      }
      if (this.#isActive() && outcome.kind === "backedUp") {
        await this.#readStatus();
        void this.#readRecent();
      }
    } finally {
      this.isBackingUp = false;
    }
  }

  /** Says how a backup the person asked for ended. */
  tell(ended: BackupWorkOutcome): void {
    const made = ended.kind === "backedUp" ? ended.outcome : BROKE;
    switch (made.kind) {
      case "written":
        this.notices().show({
          tone: "plain",
          icon: CircleCheck,
          title: m.backups_backed_up(),
        });
        return;
      case "nothingToBackUp":
        this.notices().show({
          tone: "plain",
          icon: CircleCheck,
          title: m.backups_nothing_to_back_up(),
        });
        return;
      case "stopped":
        this.notices().show({
          tone: "plain",
          icon: CircleAlert,
          title: m.backups_backup_stopped(),
        });
        return;
      case "failed":
        if (made.failure === "outOfSpace") {
          this.#fail(outOfSpaceWords(), false);
        } else {
          this.#fail(m.backups_backup_failed(), true);
        }
    }
  }

  async putOffLinking(): Promise<void> {
    ++this.#foldersRead;
    this.foldersToLink = { ...this.foldersToLink, putOff: true };
    await this.backups.putOffLinkingFolders();
  }

  #fail(title: string, offersRetry: boolean): void {
    const failure =
      offersRetry && this.#isActive()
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
    this.#shownFailure = failure;
    this.notices().show(failure);
    this.works.toldFailure("backingUp", () => {
      this.notices().withdraw(failure);
    });
  }

  #withdrawFailure(): void {
    if (this.#shownFailure !== undefined) {
      this.notices().withdraw(this.#shownFailure);
      this.#shownFailure = undefined;
    }
  }
}
