import { createContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";

import type { BackupsAttention } from "#lib/backups/backup-words.ts";
import type { IpcError, MissingFolder, StorageUse } from "#lib/ipc/bindings.ts";
import { NewestRead } from "#lib/page/newest-read.ts";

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
  readonly #folderReads = new NewestRead();
  readonly #backupReads = new NewestRead();
  readonly #refreshedAlong = new SvelteSet<() => Promise<void>>();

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

  /** Refreshes another place that shows the same folders whenever this one is refreshed, until the returned function is called. */
  refreshAlong(refresh: () => Promise<void>): () => void {
    this.#refreshedAlong.add(refresh);
    return () => {
      this.#refreshedAlong.delete(refresh);
    };
  }

  async refresh(): Promise<void> {
    await Promise.all([
      this.gather(),
      ...Array.from(this.#refreshedAlong, (refresh) => refresh()),
    ]);
  }

  stop(): void {
    this.#folderReads.end();
    this.#backupReads.end();
  }

  async gather(): Promise<void> {
    const takesFolders = this.#folderReads.begin();
    const takesBackups = this.#backupReads.begin();
    const [missing, stopped] = await Promise.all([
      this.sources.missingFolders(),
      this.sources.backupsStopped?.(),
    ]);
    if (takesBackups({ status: "ok" })) {
      this.#backupsStopped = stopped;
    }
    if (!takesFolders(missing)) {
      return;
    }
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
