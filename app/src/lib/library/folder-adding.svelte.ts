import type {
  FolderBeingAdded,
  FolderScanState,
  FolderToLink,
  IpcErrorCode,
  LibraryFolder,
} from "#lib/ipc/bindings.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";

import type { AddFolder } from "./add-folder";
import { addFailureNotice } from "./add-failure";
import {
  FolderOrderOffers,
  type FolderOrderOffer,
} from "./folder-order-offers.ts";
import type { FolderRemovals } from "./folder-removals.ts";
import type { FolderScanFollower, ScanId } from "./folder-scans";
import { type FolderOutcome, FollowedAdd } from "./followed-add.svelte";
import {
  FollowedImports,
  type ImportResult,
  type PendingImport,
} from "./followed-imports.svelte.ts";

export type MayPick = () => Promise<boolean>;

const ALWAYS_PICK: MayPick = () => Promise.resolve(true);
const MOVABLE_AT_ONCE = (): Promise<void> => Promise.resolve();

interface AddingOptions {
  readonly mayPick?: MayPick;
  readonly orders?: FolderOrderOffers;
  /** Resolves once what an answer shows may move the page. */
  readonly untilMovable?: () => Promise<void>;
}

export class FolderAdding implements FolderScanFollower {
  readonly #followed = new FollowedAdd();
  readonly #imports = new FollowedImports();
  readonly #orders: FolderOrderOffers;
  readonly #mayPick: MayPick;
  readonly #untilMovable: () => Promise<void>;
  #isAsking = false;
  #isPicking = $state(false);
  #awaited: ScanId | undefined = $state();
  #failure: Notice | undefined;

  constructor(
    private readonly addFolder: AddFolder,
    private readonly notices: () => Notices,
    {
      mayPick = ALWAYS_PICK,
      orders = new FolderOrderOffers(),
      untilMovable = MOVABLE_AT_ONCE,
    }: AddingOptions = {},
  ) {
    this.#mayPick = mayPick;
    this.#orders = orders;
    this.#untilMovable = untilMovable;
  }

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
    return this.#orders.offers;
  }

  orderOffersBesides(removals: FolderRemovals): readonly FolderOrderOffer[] {
    return this.#orders.offersBesides(removals);
  }

  dismissOrderOffer(folder: LibraryFolder["id"]): void {
    this.#orders.dismiss(folder);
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
    this.#orders.follow(state);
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

  async add(linkedBefore?: FolderToLink): Promise<void> {
    if (this.#isAsking || this.isPickDisabled) {
      return;
    }
    this.#isAsking = true;
    try {
      if (!(await this.#mayPick())) {
        return;
      }
    } finally {
      this.#isAsking = false;
    }
    await this.addWith(() => this.addFolder(linkedBefore), linkedBefore);
  }

  async addWith(
    addFolder: AddFolder,
    linkedBefore?: FolderToLink,
  ): Promise<void> {
    this.#isPicking = true;
    const result = await this.#orders
      .add(async () => {
        const added = await addFolder();
        await this.#untilMovable();
        return added;
      })
      .finally(() => {
        this.#isPicking = false;
      });
    if (result.status === "error") {
      this.#fail(result.error.code, linkedBefore);
      return;
    }
    if (result.data !== null && "failure" in result.data) {
      const { scan, failure } = result.data;
      if (failure !== null) {
        this.#fail(failure, linkedBefore);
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

  #fail(code: IpcErrorCode, linkedBefore?: FolderToLink): void {
    this.#failure = addFailureNotice(code, () => {
      void this.add(linkedBefore);
    });
    this.notices().show(this.#failure);
  }
}
