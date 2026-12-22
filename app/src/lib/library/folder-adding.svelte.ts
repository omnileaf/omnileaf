import { SvelteMap } from "svelte/reactivity";

import type {
  FolderBeingAdded,
  FolderScan,
  FolderScanState,
  IpcErrorCode,
  LibraryFolder,
} from "#lib/ipc/bindings.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";

import type { AddFolder } from "./add-folder";
import { addFailureNotice } from "./add-failure";
import type { FolderScanFollower, ScanId } from "./folder-scans";
import { type FolderOutcome, FollowedAdd } from "./followed-add.svelte";
import {
  FollowedImports,
  type ImportResult,
  type PendingImport,
} from "./followed-imports.svelte.ts";

export type MayPick = () => Promise<boolean>;

const ALWAYS_PICK: MayPick = () => Promise.resolve(true);

export interface FolderOrderOffer {
  readonly scan: ScanId;
  readonly folder: LibraryFolder["id"];
  readonly name: string;
}

export class FolderAdding implements FolderScanFollower {
  readonly #followed = new FollowedAdd();
  readonly #imports = new FollowedImports();
  readonly #pendingOrders = new Set<ScanId>();
  readonly #orderOffers = new SvelteMap<
    LibraryFolder["id"],
    FolderOrderOffer
  >();
  #isAsking = false;
  #isPicking = $state(false);
  #awaited: ScanId | undefined = $state();
  #failure: Notice | undefined;

  constructor(
    private readonly addFolder: AddFolder,
    private readonly notices: () => Notices,
    private readonly mayPick: MayPick = ALWAYS_PICK,
  ) {}

  get outcome(): FolderOutcome {
    const legacy = this.legacyOutcome;
    if (legacy.kind !== "idle") {
      return legacy;
    }
    const active = this.pendingImports.find(
      ({ progress }) => progress.kind !== "queued",
    );
    if (active !== undefined && active.progress.kind !== "queued") {
      return active.progress;
    }
    const finished = this.importResults.at(-1);
    return finished === undefined
      ? legacy
      : { kind: "scanned", scan: finished.result };
  }

  get legacyOutcome(): FolderOutcome {
    return this.#isPicking || this.#isAwaiting
      ? { kind: "adding" }
      : this.#followed.outcome;
  }

  get beingAdded(): FolderBeingAdded | undefined {
    return this.#followed.beingAdded;
  }

  get pendingImports(): readonly PendingImport[] {
    return this.#imports.pending;
  }

  get importResults(): readonly ImportResult[] {
    return this.#imports.results;
  }

  get orderOffers(): readonly FolderOrderOffer[] {
    return [...this.#orderOffers.values()];
  }

  #finishOrderOffer(scan: ScanId, result: FolderScan): void {
    if (this.#pendingOrders.delete(scan) && result.folder != null) {
      this.#orderOffers.set(result.folder, {
        scan,
        folder: result.folder,
        name: result.name,
      });
    }
  }

  dismissOrderOffer(folder: LibraryFolder["id"]): void {
    this.#orderOffers.delete(folder);
  }

  get isAdding(): boolean {
    return this.#legacyIsAdding || this.pendingImports.length > 0;
  }

  get isPickDisabled(): boolean {
    return this.#legacyIsAdding;
  }

  get #legacyIsAdding(): boolean {
    const { kind } = this.legacyOutcome;
    return kind === "adding" || kind === "finding" || kind === "reading";
  }

  get finishedShown(): readonly ScanId[] {
    return [...this.#followed.finishedShown, ...this.#imports.finishedShown];
  }

  hidesLinkedImport(
    id: LibraryFolder["id"],
    isHidden: (scan: ScanId) => boolean,
  ): boolean {
    return this.#imports.hiddenFolder(id, isHidden);
  }

  importedFolder(scan: ScanId): LibraryFolder["id"] | undefined {
    return this.#imports.folderOf(scan);
  }

  dismissImport(scan: ScanId): void {
    this.#imports.dismiss(scan);
  }

  holdImport(scan: ScanId): void {
    this.#imports.hold(scan);
  }

  releaseImport(scan: ScanId): void {
    this.#imports.release(scan);
  }

  get #isAwaiting(): boolean {
    const latest = this.#followed.latest;
    return (
      this.#awaited !== undefined &&
      (latest === undefined || latest < this.#awaited)
    );
  }

  follow(state: FolderScanState): void {
    const { scan, task } = state;
    if (task.kind !== "rescanning") {
      if (task.step.kind === "finished") {
        this.#finishOrderOffer(scan, task.step.result);
      } else if (
        task.step.kind === "failed" ||
        task.step.kind === "cancelled"
      ) {
        this.#pendingOrders.delete(scan);
      }
    }
    if (state.task.kind === "importing") {
      const failure = this.#imports.follow(state);
      if (failure !== undefined) {
        this.#fail(failure);
      }
      return;
    }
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
    if (this.#isAsking || this.isPickDisabled) {
      return;
    }
    this.#isAsking = true;
    try {
      if (!(await this.mayPick())) {
        return;
      }
    } finally {
      this.#isAsking = false;
    }
    await this.addWith(this.addFolder);
  }

  async addWith(addFolder: AddFolder): Promise<void> {
    this.#isPicking = true;
    const result = await addFolder();
    this.#isPicking = false;
    if (result.status === "error") {
      this.#fail(result.error.code);
      return;
    }
    if (
      result.data !== null &&
      (!("failure" in result.data) || result.data.failure === null)
    ) {
      const { scan } = result.data;
      this.#pendingOrders.add(scan);
      const legacy = this.#followed.outcome;
      if (this.#followed.latest === scan && legacy.kind === "scanned") {
        this.#finishOrderOffer(scan, legacy.scan);
      }
      const imported = this.importResults.find((item) => item.scan === scan);
      if (imported !== undefined) {
        this.#finishOrderOffer(scan, imported.result);
      }
    }
    if (result.data !== null && "failure" in result.data) {
      const { scan, failure } = result.data;
      if (failure !== null) {
        this.#fail(failure);
      }
      this.#awaited =
        this.#awaited === undefined || scan > this.#awaited
          ? scan
          : this.#awaited;
    }
  }

  dismissLegacy(): void {
    this.#followed.dismiss();
  }

  dismiss(): void {
    this.#followed.dismiss();
    const latest = this.importResults.at(-1);
    if (latest !== undefined) {
      this.dismissImport(latest.scan);
    }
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
