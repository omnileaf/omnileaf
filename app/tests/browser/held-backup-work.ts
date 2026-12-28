import { expect, type Page } from "@playwright/test";

import { FakeBackupWork } from "../../src/lib/ipc/fake-backup-work.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";

type HeldCommand =
  | "backUpNow"
  | "saveBackupCopy"
  | "chooseBackup"
  | "chooseRecentBackup"
  | "chooseHomeBackup"
  | "restoreBackup"
  | "undoRestore";

/** Backup commands that each wait until a test lets them through, with their work told to the page as the core tells it. */
export class HeldBackupWork {
  /** The work as listed, for a test to move on from one stage to another. */
  work = new FakeBackupWork();
  readonly #waiting = new Map<HeldCommand, (() => void)[]>();
  #page: Page | undefined;

  constructor(private readonly nowMs: number) {}

  follow(page: Page): void {
    this.#page = page;
    this.#waiting.clear();
    this.work = new FakeBackupWork(
      (list) => this.#tell(list),
      () => this.nowMs,
    );
  }

  /** Lets every command still waiting go on with nobody listening. */
  release(): void {
    this.#page = undefined;
    for (const waiting of this.#waiting.values()) {
      for (const letThrough of waiting.splice(0)) {
        letThrough();
      }
    }
  }

  async finish(command: HeldCommand): Promise<void> {
    await this.asked(command);
    this.#waiting.get(command)?.shift()?.();
  }

  /** Waits until the page has asked for a command. */
  async asked(command: HeldCommand): Promise<void> {
    await expect
      .poll(() => this.#waiting.get(command)?.length ?? 0)
      .toBeGreaterThan(0);
  }

  holding(backend: FakeBackend): FakeBackend {
    const tracked = (): Pick<FakeBackend, HeldCommand> =>
      this.work.tracking({
        backUpNow: this.#held("backUpNow", backend.backUpNow),
        saveBackupCopy: this.#held("saveBackupCopy", backend.saveBackupCopy),
        chooseBackup: this.#held("chooseBackup", backend.chooseBackup),
        chooseRecentBackup: this.#held(
          "chooseRecentBackup",
          backend.chooseRecentBackup,
        ),
        chooseHomeBackup: this.#held(
          "chooseHomeBackup",
          backend.chooseHomeBackup,
        ),
        openSealedBackup: backend.openSealedBackup,
        restoreBackup: this.#held("restoreBackup", backend.restoreBackup),
        undoRestore: this.#held("undoRestore", backend.undoRestore),
        chooseBackupsFolder: backend.chooseBackupsFolder,
      });
    return {
      ...backend,
      backUpNow: () => tracked().backUpNow(),
      saveBackupCopy: (password) => tracked().saveBackupCopy(password),
      chooseBackup: () => tracked().chooseBackup(),
      chooseRecentBackup: (id) => tracked().chooseRecentBackup(id),
      chooseHomeBackup: (unreadable) => tracked().chooseHomeBackup(unreadable),
      restoreBackup: (handle) => tracked().restoreBackup(handle),
      undoRestore: (safetyCopy) => tracked().undoRestore(safetyCopy),
      backupWork: () => this.work.commands.backupWork(),
      takeBackupResult: (id) => this.work.commands.takeBackupResult(id),
      cancelBackupFetch: (id) => this.work.commands.cancelBackupFetch(id),
    };
  }

  #held<Args extends unknown[], Answer>(
    name: HeldCommand,
    command: (...asked: Args) => Answer | Promise<Answer>,
  ): (...asked: Args) => Promise<Answer> {
    return (...asked) =>
      new Promise<void>((letThrough) => {
        const waiting = this.#waiting.get(name) ?? [];
        waiting.push(letThrough);
        this.#waiting.set(name, waiting);
      }).then(() => command(...asked));
  }

  async #tell(
    list: ReturnType<FakeBackupWork["commands"]["backupWork"]>,
  ): Promise<void> {
    if (this.#page !== undefined) {
      await emitFakeEvent(this.#page, "backup-work-changed", list).catch(
        () => undefined,
      );
    }
  }
}
