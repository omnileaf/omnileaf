import { getContext, setContext } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";

import type {
  FolderScan,
  FolderScanState,
  LibraryFolder,
} from "#lib/ipc/bindings.ts";

import type { FolderScanFollower, ScanId } from "./folder-scans.ts";

export interface FolderOrderOffer {
  readonly scan: ScanId;
  readonly folder: LibraryFolder["id"];
  readonly name: string;
}

export class FolderOrderOffers implements FolderScanFollower {
  readonly #pending = new SvelteSet<ScanId>();
  readonly #offers = new SvelteMap<LibraryFolder["id"], FolderOrderOffer>();
  readonly finishedShown: readonly ScanId[] = [];

  get offers(): readonly FolderOrderOffer[] {
    return [...this.#offers.values()];
  }

  track(scan: ScanId, result: FolderScan | undefined): void {
    this.#pending.add(scan);
    if (result !== undefined) {
      this.#finish(scan, result);
    }
  }

  dismiss(folder: LibraryFolder["id"]): void {
    this.#offers.delete(folder);
  }

  follow({ scan, task }: FolderScanState): void {
    if (task.kind === "rescanning") {
      return;
    }
    if (task.step.kind === "finished") {
      this.#finish(scan, task.step.result);
    } else if (task.step.kind === "failed" || task.step.kind === "cancelled") {
      this.#pending.delete(scan);
    }
  }

  heardAll(): void {}

  #finish(scan: ScanId, result: FolderScan): void {
    if (this.#pending.delete(scan) && result.folder != null) {
      this.#offers.set(result.folder, {
        scan,
        folder: result.folder,
        name: result.name,
      });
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
