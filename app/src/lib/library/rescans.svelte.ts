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

export type FolderOf = (id: LibraryFolder["id"]) => LibraryFolder | undefined;

type Rescanning = Extract<ScanTask, { kind: "rescanning" }>;

const NOT_STARTED: ScanStep = { kind: "finding", found: 0 };

export class Rescans implements FolderScanFollower {
  status: RescanStatus = $state({ kind: "idle" });

  readonly #emptied = new SvelteMap<LibraryFolder["id"], EmptiedFolder>();
  readonly #shown = new ShownScan();
  #pending: FolderScanState | undefined;

  constructor(
    private readonly rescanFolder: RescanFolder,
    private readonly removeFolderBooks: RemoveFolderBooks,
    private readonly folderOf: FolderOf,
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
      this.#acknowledgeSuperseded(state, state.task.folder);
      return;
    }
    this.#pending = state;
    if (!this.showPending()) {
      this.#leave(state.task);
    }
  }

  showPending(): boolean {
    const state = this.#pending;
    if (state?.task.kind !== "rescanning") {
      return false;
    }
    const folder = this.folderOf(state.task.folder);
    if (folder === undefined) {
      return false;
    }
    this.#pending = undefined;
    this.#show(folder, state.task);
    this.#shown.markFinishedShown(state);
    return true;
  }

  heardAll(states: readonly FolderScanState[]): void {
    if (!this.#shown.isRunningMissingFrom(states)) {
      return;
    }
    this.#pending = undefined;
    const { status } = this;
    if (status.kind === "finding" || status.kind === "reading") {
      this.status = { kind: "idle" };
    }
  }

  #acknowledgeSuperseded(
    state: FolderScanState,
    folder: LibraryFolder["id"],
  ): void {
    if (
      state.scan !== this.#shown.latest &&
      this.folderOf(folder) !== undefined
    ) {
      this.#shown.markFinishedShown(state);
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
