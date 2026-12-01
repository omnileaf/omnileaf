import { SvelteMap } from "svelte/reactivity";

import type {
  commands,
  FolderRescan,
  FolderScanState,
  LibraryFolder,
  RescanOutcome,
  ScanStep as CoreScanStep,
  SkippedType,
} from "#lib/ipc/bindings.ts";

import { type FolderScanFollower, isFinished, isNewer } from "./folder-scans";
import type { RescanFolder } from "./rescan-folder";
import { followScan, type ScanStep, toScanStep } from "./scan-step";

export type RemoveFolderBooks = typeof commands.removeBooksOfEmptiedFolder;

export type RescanStatus =
  | { readonly kind: "idle" }
  | (ScanStep & { readonly folder: LibraryFolder })
  | {
      readonly kind: "finished";
      readonly folder: LibraryFolder;
      readonly outcome: RescanOutcome;
      readonly skippedTypes: readonly SkippedType[];
    }
  | { readonly kind: "failed"; readonly folder: LibraryFolder }
  | { readonly kind: "removingBooks"; readonly folder: LibraryFolder };

export type EmptiedFolder = "foundEmpty" | "removalFailed";

export type FolderOf = (id: LibraryFolder["id"]) => LibraryFolder | undefined;

const NOWHERE: FolderOf = () => undefined;

const LAST_REVISION = Number.MAX_SAFE_INTEGER;

export class Rescans implements FolderScanFollower {
  status: RescanStatus = $state({ kind: "idle" });

  readonly #emptied = new SvelteMap<LibraryFolder["id"], EmptiedFolder>();
  readonly #finishedSeen: number[] = [];
  #shown: Pick<FolderScanState, "scan" | "revision"> | undefined;
  #own: { folder: LibraryFolder; scan?: number } | undefined;

  constructor(
    private readonly rescanFolder: RescanFolder,
    private readonly removeFolderBooks: RemoveFolderBooks,
    private readonly folderOf: FolderOf = NOWHERE,
  ) {}

  get finishedSeen(): readonly number[] {
    return this.#finishedSeen;
  }

  follow(state: FolderScanState): void {
    if (state.task.kind !== "rescanning") {
      return;
    }
    const own = this.#own;
    if (own !== undefined && own.folder.id === state.task.folder) {
      own.scan = state.scan;
      this.#see(state);
      return;
    }
    const folder = this.folderOf(state.task.folder);
    if (
      own !== undefined ||
      folder === undefined ||
      !isNewer(state, this.#shown)
    ) {
      return;
    }
    this.#shown = state;
    this.#see(state);
    this.#show(folder, state.step);
  }

  #see(state: FolderScanState): void {
    if (isFinished(state.step)) {
      this.#finishedSeen.push(state.scan);
    }
  }

  #show(folder: LibraryFolder, step: CoreScanStep): void {
    switch (step.kind) {
      case "started":
        this.status = { kind: "finding", found: 0, folder };
        return;
      case "running":
        if (step.progress.stage !== "adding") {
          this.status = { ...toScanStep(step.progress), folder };
        }
        return;
      case "rescanned":
        this.#finish(folder, step.rescan);
        return;
      case "added":
      case "failed":
        this.status = { kind: "failed", folder };
        return;
    }
  }

  #finish(
    folder: LibraryFolder,
    {
      outcome,
      skippedTypes = [],
    }: Pick<FolderRescan, "outcome" | "skippedTypes">,
  ): void {
    this.status = { kind: "finished", folder, outcome, skippedTypes };
    if (outcome.kind === "foundEmpty") {
      this.#emptied.set(folder.id, "foundEmpty");
    } else {
      this.#emptied.delete(folder.id);
    }
  }

  get isBusy(): boolean {
    return (
      this.status.kind === "finding" ||
      this.status.kind === "reading" ||
      this.status.kind === "removingBooks"
    );
  }

  isRescanning(folder: LibraryFolder): boolean {
    return (
      this.isBusy &&
      this.status.kind !== "idle" &&
      this.status.folder.id === folder.id
    );
  }

  emptied(folder: LibraryFolder): EmptiedFolder | undefined {
    return this.#emptied.get(folder.id);
  }

  async rescan(folder: LibraryFolder): Promise<void> {
    this.status = { kind: "finding", found: 0, folder };
    const own: { folder: LibraryFolder; scan?: number } = { folder };
    this.#own = own;
    const result = await this.rescanFolder(
      folder.id,
      followScan(
        () => this.isBusy,
        (step) => {
          this.status = { ...step, folder };
        },
      ),
    );
    this.#own = undefined;
    if (own.scan !== undefined) {
      this.#shown = { scan: own.scan, revision: LAST_REVISION };
    }
    if (result.status === "error") {
      this.status = { kind: "failed", folder };
      return;
    }
    this.#finish(folder, result.data);
  }

  async removeBooks(folder: LibraryFolder): Promise<number | undefined> {
    this.status = { kind: "removingBooks", folder };
    const result = await this.removeFolderBooks(folder.id);
    if (result.status === "error") {
      this.#emptied.set(folder.id, "removalFailed");
      this.status = { kind: "idle" };
      return undefined;
    }
    if (result.data.kind === "kept") {
      await this.rescan(folder);
      return undefined;
    }
    this.#emptied.delete(folder.id);
    this.status = { kind: "idle" };
    return result.data.books;
  }
}
