import type {
  FolderBeingAdded,
  FolderScanState,
  IpcErrorCode,
} from "#lib/ipc/bindings.ts";
import { forgetRestoredBackup } from "#lib/library-backup/backup-operation.svelte.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";

import type { AddFolder } from "./add-folder";
import { addFailureNotice } from "./add-failure";
import type { FolderScanFollower, ScanId } from "./folder-scans";
import { type FolderOutcome, FollowedAdd } from "./followed-add.svelte";

export type MayPick = () => Promise<boolean>;

const ALWAYS_PICK: MayPick = () => Promise.resolve(true);

export class FolderAdding implements FolderScanFollower {
  readonly #followed = new FollowedAdd();
  #isPicking = $state(false);
  #awaited: ScanId | undefined = $state();
  #failure: Notice | undefined;

  constructor(
    private readonly addFolder: AddFolder,
    private readonly notices: () => Notices,
    private readonly mayPick: MayPick = ALWAYS_PICK,
  ) {}

  get outcome(): FolderOutcome {
    return this.#isPicking || this.#isAwaiting
      ? { kind: "adding" }
      : this.#followed.outcome;
  }

  get beingAdded(): FolderBeingAdded | undefined {
    return this.#followed.beingAdded;
  }

  get isAdding(): boolean {
    const { kind } = this.outcome;
    return kind === "adding" || kind === "finding" || kind === "reading";
  }

  get finishedShown(): readonly ScanId[] {
    return this.#followed.finishedShown;
  }

  get #isAwaiting(): boolean {
    const latest = this.#followed.latest;
    return (
      this.#awaited !== undefined &&
      (latest === undefined || latest < this.#awaited)
    );
  }

  follow(state: FolderScanState): void {
    const before = this.#followed.latest;
    this.#followed.follow(state);
    const { latest } = this.#followed;
    if (latest !== undefined && (before === undefined || latest > before)) {
      this.#isPicking = false;
    }
    if (this.#followed.outcome.kind === "scanned") {
      this.withdrawFailure();
    }
  }

  heardAll(states: readonly FolderScanState[]): void {
    this.#followed.heardAll(states);
  }

  async add(): Promise<void> {
    if (await this.mayPick()) {
      await this.addWith(this.addFolder);
    }
  }

  async addWith(addFolder: AddFolder): Promise<void> {
    this.#isPicking = true;
    const result = await addFolder();
    this.#isPicking = false;
    if (result.status === "error") {
      this.#fail(result.error.code);
      return;
    }
    if (result.data !== null) {
      const { scan, failure } = result.data;
      if (failure === null) {
        forgetRestoredBackup();
      } else {
        this.#fail(failure);
      }
      this.#awaited =
        this.#awaited === undefined || scan > this.#awaited
          ? scan
          : this.#awaited;
    }
  }

  dismiss(): void {
    this.#followed.dismiss();
  }

  withdrawFailure(): void {
    if (this.#failure !== undefined) {
      this.notices().withdraw(this.#failure);
    }
  }

  #fail(code: IpcErrorCode): void {
    this.#failure = addFailureNotice(code, () => {
      void this.add();
    });
    this.notices().show(this.#failure);
  }
}
