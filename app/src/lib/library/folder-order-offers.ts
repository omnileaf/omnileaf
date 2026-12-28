import { getContext, setContext } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import type {
  FolderScan,
  FolderScanState,
  LibraryFolder,
} from "#lib/ipc/bindings.ts";

import {
  type PreferenceStore,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";

import type { AddFolder } from "./add-folder.ts";
import type { FolderRemovals } from "./folder-removals.ts";
import type { FolderScanFollower, ScanId } from "./folder-scans.ts";
import { UntoldAdds } from "./untold-adds.ts";

const KEPT_OFFERS_KEY = "omnileaf.folderOrderOffers";

export interface FolderOrderOffer {
  readonly scan: ScanId | undefined;
  readonly folder: LibraryFolder["id"];
  readonly name: string;
}

interface EarlyFolderOutcome {
  readonly revision: number;
  readonly lastWaitingCommand: number;
  readonly offer: FolderOrderOffer | undefined;
}

interface KeptOffer {
  readonly folder: LibraryFolder["id"];
  readonly name: string;
  readonly isTold: boolean;
}

function isKeptOffer(value: unknown): value is KeptOffer {
  return (
    typeof value === "object" &&
    value !== null &&
    "folder" in value &&
    typeof value.folder === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    "isTold" in value &&
    typeof value.isTold === "boolean"
  );
}

function keptOffers(stored: string | null): readonly KeptOffer[] | undefined {
  if (stored === null) {
    return undefined;
  }
  try {
    const kept: unknown = JSON.parse(stored);
    return Array.isArray(kept) ? kept.filter(isKeptOffer) : undefined;
  } catch {
    return undefined;
  }
}

export class FolderOrderOffers implements FolderScanFollower {
  #lastCommand = 0;
  readonly #awaitingReply = new SvelteSet<number>();
  readonly #earlyOutcomes = new SvelteMap<ScanId, EarlyFolderOutcome>();
  readonly #pending = new SvelteSet<ScanId>();
  readonly #offers = new SvelteMap<LibraryFolder["id"], FolderOrderOffer>();
  readonly #told = new SvelteSet<LibraryFolder["id"]>();
  readonly #kept: StoredPreference;
  readonly finishedShown: readonly ScanId[] = [];
  readonly untold = new UntoldAdds();

  constructor(store?: PreferenceStore) {
    this.#kept = new StoredPreference(store, KEPT_OFFERS_KEY);
    this.#takeKept();
  }

  get offers(): readonly FolderOrderOffer[] {
    return [...this.#offers.values()];
  }

  offersBesides(removals: FolderRemovals): readonly FolderOrderOffer[] {
    return this.offers.filter(
      ({ scan, folder }) =>
        (scan === undefined || !removals.hasImport(scan)) &&
        !removals.has(folder),
    );
  }

  /** Whether a finished scan has a folder to offer once the command that started it answers. */
  isAwaited(scan: ScanId): boolean {
    return this.#earlyOutcomes.get(scan)?.offer !== undefined;
  }

  isTold(folder: LibraryFolder["id"]): boolean {
    return this.#told.has(folder);
  }

  tell(folder: LibraryFolder["id"]): void {
    this.#takeKept();
    if (this.#offers.has(folder) && !this.#told.has(folder)) {
      this.#told.add(folder);
      this.#keep();
    }
  }

  /** Follows what another window offered or cleared. */
  followStorage({ key }: Pick<StorageEvent, "key">): void {
    if (key === KEPT_OFFERS_KEY) {
      this.#takeKept();
    }
  }

  async add(addFolder: AddFolder): ReturnType<AddFolder> {
    const waiting = ++this.#lastCommand;
    this.#awaitingReply.add(waiting);
    try {
      const result = await addFolder();
      if (
        result.status === "ok" &&
        result.data !== null &&
        (!("failure" in result.data) || result.data.failure === null)
      ) {
        this.untold.start(result.data.scan);
        this.#track(result.data.scan, waiting);
      }
      return result;
    } finally {
      this.#awaitingReply.delete(waiting);
      this.#discardUnclaimedOutcomes();
    }
  }

  #track(scan: ScanId, waiting: number): void {
    const early = this.#earlyOutcomes.get(scan);
    if (early === undefined || early.lastWaitingCommand < waiting) {
      this.#pending.add(scan);
      return;
    }
    this.#earlyOutcomes.delete(scan);
    this.#offer(early.offer);
  }

  #discardUnclaimedOutcomes(): void {
    const oldest = this.#awaitingReply.values().next().value;
    if (oldest === undefined) {
      this.#earlyOutcomes.clear();
      return;
    }
    for (const [scan, outcome] of this.#earlyOutcomes) {
      if (outcome.lastWaitingCommand < oldest) {
        this.#earlyOutcomes.delete(scan);
      }
    }
  }

  offerDropped(scans: readonly FolderScan[]): void {
    for (const scan of scans) {
      if (scan.folder != null) {
        this.#offer({ scan: undefined, folder: scan.folder, name: scan.name });
      }
    }
  }

  dismiss(folder: LibraryFolder["id"]): void {
    this.#takeKept();
    if (this.#offers.delete(folder)) {
      this.#told.delete(folder);
      this.#keep();
    }
  }

  /** Kept offers outlive the library they were made in, and another library counts its folders from the same number, so only a linked folder of the same name is still asked about. */
  async forgetGone(
    readFolders: () => Promise<readonly LibraryFolder[] | undefined>,
  ): Promise<void> {
    const kept = this.offers;
    if (kept.length === 0) {
      return;
    }
    const folders = await readFolders();
    if (folders === undefined) {
      return;
    }
    for (const offer of kept) {
      const isThere = folders.some(
        ({ id, kind, name }) =>
          id === offer.folder && kind === "linked" && name === offer.name,
      );
      if (!isThere && this.#offers.get(offer.folder) === offer) {
        this.dismiss(offer.folder);
      }
    }
  }

  follow({ scan, revision, task }: FolderScanState): void {
    if (
      task.kind === "rescanning" ||
      task.step.kind === "running" ||
      task.step.kind === "queued"
    ) {
      return;
    }
    const result = task.step.kind === "finished" ? task.step.result : undefined;
    const offer =
      result?.folder == null
        ? undefined
        : { scan, folder: result.folder, name: result.name };
    if (this.#pending.delete(scan)) {
      this.#offer(offer);
    } else if (
      this.#awaitingReply.size > 0 &&
      revision > (this.#earlyOutcomes.get(scan)?.revision ?? -1)
    ) {
      this.#earlyOutcomes.set(scan, {
        revision,
        lastWaitingCommand: this.#lastCommand,
        offer,
      });
    }
  }

  heardAll(): void {}

  #offer(offer: FolderOrderOffer | undefined): void {
    if (offer !== undefined) {
      this.#takeKept();
      this.#offers.set(offer.folder, offer);
      this.#told.delete(offer.folder);
      this.#keep();
    }
  }

  #takeKept(): void {
    const kept = keptOffers(this.#kept.read());
    if (kept === undefined) {
      return;
    }
    const folders = new Set(kept.map(({ folder }) => folder));
    for (const folder of [...this.#offers.keys()]) {
      if (!folders.has(folder)) {
        this.#offers.delete(folder);
        this.#told.delete(folder);
      }
    }
    for (const { folder, name, isTold } of kept) {
      if (!this.#offers.has(folder)) {
        this.#offers.set(folder, { scan: undefined, folder, name });
      }
      if (isTold) {
        this.#told.add(folder);
      }
    }
  }

  #keep(): void {
    const kept = this.offers.map(({ folder, name }): KeptOffer => ({
      folder,
      name,
      isTold: this.isTold(folder),
    }));
    this.#kept.writeIfPossible(JSON.stringify(kept));
  }
}

const FOLDER_ORDER_OFFERS = Symbol("folder order offers");

export function shareFolderOrderOffers(
  offers: FolderOrderOffers,
): FolderOrderOffers {
  return setContext(FOLDER_ORDER_OFFERS, offers);
}

export function folderOrderOffers(): FolderOrderOffers {
  return (
    getContext<FolderOrderOffers | undefined>(FOLDER_ORDER_OFFERS) ??
    new FolderOrderOffers()
  );
}
