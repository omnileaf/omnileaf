import { createContext } from "svelte";

import type { BackupsAttention } from "#lib/backups/backup-words.ts";
import type { IpcError, MissingFolder, StorageUse } from "#lib/ipc/bindings.ts";

/** Backups that have stopped for three days, with the home folder whose Backups folder they go to. */
export interface BackupsStopped {
  readonly attention: BackupsAttention;
  readonly home: string;
}

export type Problem =
  | { readonly kind: "missingFolder"; readonly missing: MissingFolder }
  | { readonly kind: "lowSpace"; readonly freeBytes: number }
  | { readonly kind: "backupsStopped"; readonly stopped: BackupsStopped };

type Answer<Value> =
  | { readonly status: "ok"; readonly data: Value }
  | { readonly status: "error"; readonly error: IpcError };

export interface ProblemSources {
  readonly missingFolders: () => Promise<Answer<MissingFolder[]>>;
  readonly storageUse: () => StorageUse | undefined;
  readonly backupsStopped?: () => Promise<BackupsStopped | undefined>;
}

export class NeedsAttention {
  #folderProblems: readonly Problem[] = $state.raw([]);
  #backupsStopped: BackupsStopped | undefined = $state.raw();
  #isShown = $state(false);

  constructor(
    private readonly sources: ProblemSources,
    private readonly onError: (error: IpcError) => void,
  ) {}

  get problems(): readonly Problem[] {
    const used = this.sources.storageUse();
    const stopped = this.#backupsStopped;
    if (used?.isLow !== true && stopped === undefined) {
      return this.#folderProblems;
    }
    return [
      ...this.#folderProblems,
      ...(used?.isLow === true
        ? [{ kind: "lowSpace", freeBytes: used.freeBytes } as const]
        : []),
      ...(stopped === undefined
        ? []
        : [{ kind: "backupsStopped", stopped } as const]),
    ];
  }

  get isShown(): boolean {
    return this.#isShown;
  }

  show(): void {
    this.#isShown = true;
  }

  hide(): void {
    this.#isShown = false;
  }

  async gather(): Promise<void> {
    const [missing, stopped] = await Promise.all([
      this.sources.missingFolders(),
      this.sources.backupsStopped?.(),
    ]);
    this.#backupsStopped = stopped;
    if (missing.status === "error") {
      this.onError(missing.error);
      return;
    }
    this.#folderProblems = missing.data.map((folder) => ({
      kind: "missingFolder",
      missing: folder,
    }));
  }
}

export const [getNeedsAttention, setNeedsAttention] =
  createContext<NeedsAttention>();
