import { getContext, setContext } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import type {
  FolderScan,
  FolderScanState,
  LibraryFolder,
} from "#lib/ipc/bindings.ts";

import type { AddFolder } from "./add-folder.ts";
import type { FolderScanFollower, ScanId } from "./folder-scans.ts";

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

export class FolderOrderOffers implements FolderScanFollower {
  #lastCommand = 0;
  readonly #awaitingReply = new SvelteSet<number>();
  readonly #earlyOutcomes = new SvelteMap<ScanId, EarlyFolderOutcome>();
  readonly #pending = new SvelteSet<ScanId>();
  readonly #offers = new SvelteMap<LibraryFolder["id"], FolderOrderOffer>();
  readonly finishedShown: readonly ScanId[] = [];

  get offers(): readonly FolderOrderOffer[] {
    return [...this.#offers.values()];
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
    this.#offers.delete(folder);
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
      this.#offers.set(offer.folder, offer);
    }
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
