import { SvelteMap } from "svelte/reactivity";

import type {
  commands,
  FolderRescan,
  FolderScanState,
  LibraryFolder,
  RescanOutcome,
  ScanTask,
  SkippedType,
} from "#lib/ipc/bindings.ts";

import {
  type FolderScanFollower,
  type ScanId,
  ShownScan,
  stepOf,
} from "./folder-scans";
import { type FolderList, folderWithId } from "./library-folders.svelte";
import type { RescanFolder } from "./rescan-folder";
import type { ScanStep } from "./scan-step";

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

export type RescanEnd = "read" | "failed";

type Rescanning = Extract<ScanTask, { kind: "rescanning" }>;

const NOT_STARTED: ScanStep = { kind: "finding", found: 0 };

/** What a finished check found goes unsaid once its folder is removed, even while the removal can still be undone. */
export function reportedStatus(
  status: RescanStatus,
  folders: FolderList,
  isBeingRemoved: (folder: LibraryFolder["id"]) => boolean,
): RescanStatus {
  if (status.kind !== "finished" && status.kind !== "failed") {
    return status;
  }
  const { id } = status.folder;
  const isGone =
    isBeingRemoved(id) ||
    (folders.kind === "loaded" && folderWithId(folders, id) === undefined);
  return isGone ? { kind: "idle" } : status;
}

export class Rescans implements FolderScanFollower {
  status: RescanStatus = $state({ kind: "idle" });

  readonly #emptied = new SvelteMap<LibraryFolder["id"], EmptiedFolder>();
  readonly #shown = new ShownScan();
  #pending: FolderScanState | undefined;

  constructor(
    private readonly rescanFolder: RescanFolder,
    private readonly removeFolderBooks: RemoveFolderBooks,
    private readonly folderList: () => FolderList,
  ) {}

  get finishedShown(): readonly ScanId[] {
    return this.#shown.finishedShown;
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

  follow(state: FolderScanState): void {
    if (state.task.kind !== "rescanning") {
      return;
    }
    if (!this.#shown.takes(state)) {
      if (state.scan !== this.#shown.latest) {
        this.#shown.markFinishedShown(state);
      }
      return;
    }
    const pending = this.#pending;
    if (pending !== undefined && pending.scan !== state.scan) {
      this.#shown.markFinishedShown(pending);
    }
    this.#pending = state;
    this.showPending();
  }

  showPending(): void {
    const state = this.#pending;
    if (state?.task.kind !== "rescanning") {
      return;
    }
    const list = this.folderList();
    const folder = folderWithId(list, state.task.folder);
    if (folder === undefined) {
      this.#leave(state.task);
    } else {
      this.#show(folder, state.task);
    }
    if (list.kind === "loaded") {
      this.#pending = undefined;
      this.#shown.markFinishedShown(state);
    }
  }

  heardAll(states: readonly FolderScanState[]): void {
    if (!this.#shown.isMissingFrom(states)) {
      return;
    }
    this.#pending = undefined;
    const { status } = this;
    if (
      status.kind === "finished" ||
      ((status.kind === "finding" || status.kind === "reading") &&
        this.#shown.isRunningMissingFrom(states))
    ) {
      this.status = { kind: "idle" };
    }
  }

  #leave({ folder, step }: Rescanning): void {
    const isShowingIt =
      this.status.kind !== "idle" && this.status.folder.id === folder;
    if (step.kind !== "running" && isShowingIt) {
      this.status = { kind: "idle" };
    }
  }

  #show(folder: LibraryFolder, { step }: Rescanning): void {
    switch (step.kind) {
      case "running":
        this.status = { ...stepOf(step.count), folder };
        return;
      case "finished":
        this.#finish(folder, step.result);
        return;
      case "failed":
        this.status = { kind: "failed", folder };
        return;
    }
  }

  #finish(
    folder: LibraryFolder,
    { outcome, skippedTypes = [] }: FolderRescan,
  ): void {
    this.status = { kind: "finished", folder, outcome, skippedTypes };
    if (outcome.kind === "foundEmpty") {
      this.#emptied.set(folder.id, "foundEmpty");
    } else {
      this.#emptied.delete(folder.id);
    }
  }

  async rescan(folder: LibraryFolder): Promise<RescanEnd> {
    this.status = { ...NOT_STARTED, folder };
    const rescanned = await this.rescanFolder(folder.id);
    if (rescanned.status === "error") {
      this.status = { kind: "failed", folder };
      return "failed";
    }
    return rescanned.data.failure === null ? "read" : "failed";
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
