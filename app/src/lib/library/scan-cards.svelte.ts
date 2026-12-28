import { SvelteMap } from "svelte/reactivity";

import type { FolderScanState } from "#lib/ipc/bindings.ts";

import type { FolderScanFollower, ScanId } from "./folder-scans";
import {
  addingOutcome,
  type FolderOutcome,
  importingOutcome,
} from "./followed-add.svelte";

export interface ScanCard {
  readonly outcome: FolderOutcome;
}

interface HeldCard {
  outcome: FolderOutcome;
  revision: number;
}

const CLOSED: FolderOutcome = { kind: "idle" };

function outcomeOf({ task }: FolderScanState): FolderOutcome | undefined {
  switch (task.kind) {
    case "adding":
      return addingOutcome(task);
    case "importing":
      return importingOutcome(task);
    case "rescanning":
      return undefined;
  }
}

export class ScanCards implements FolderScanFollower {
  readonly finishedShown: readonly ScanId[] = [];
  readonly #cards = new SvelteMap<ScanId, HeldCard>();

  has(scan: ScanId): boolean {
    return this.#cards.has(scan);
  }

  card(scan: ScanId, outcome: FolderOutcome, revision = -1): ScanCard {
    const card: HeldCard = $state({ outcome, revision });
    this.#cards.set(scan, card);
    return card;
  }

  follow(state: FolderScanState): void {
    const card = this.#cards.get(state.scan);
    const outcome = outcomeOf(state);
    if (card === undefined || outcome === undefined) {
      return;
    }
    if (state.revision > card.revision) {
      card.revision = state.revision;
      card.outcome = outcome;
    }
  }

  heardAll(states: readonly FolderScanState[]): void {
    for (const [scan, card] of this.#cards) {
      if (!states.some((state) => state.scan === scan)) {
        this.#close(scan, card);
      }
    }
  }

  /** Closes the cards that would stand still once nothing follows their scans. */
  closeUnfinished(): void {
    for (const [scan, card] of this.#cards) {
      if (card.outcome.kind !== "scanned") {
        this.#close(scan, card);
      }
    }
  }

  #close(scan: ScanId, card: HeldCard): void {
    card.outcome = CLOSED;
    this.#cards.delete(scan);
  }
}
