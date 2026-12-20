import type {
  FolderBeingAdded,
  FolderScan,
  FolderScanState,
  ScanTask,
} from "#lib/ipc/bindings.ts";

import {
  type FolderScanFollower,
  isNothingFound,
  type ScanId,
  ShownScan,
  stepOf,
} from "./folder-scans";
import type { ScanStep } from "./scan-step";

export type FolderOutcome =
  | { readonly kind: "idle" }
  | { readonly kind: "adding" }
  | ScanStep
  | { readonly kind: "scanned"; readonly scan: FolderScan };

type Adding = Extract<ScanTask, { kind: "adding" }>;

const IDLE: FolderOutcome = { kind: "idle" };

export class FollowedAdd implements FolderScanFollower {
  outcome: FolderOutcome = $state(IDLE);
  beingAdded: FolderBeingAdded | undefined = $state();
  latest: ScanId | undefined = $state();
  wasSeenRunning = $state(false);
  readonly #shown = new ShownScan();

  get finishedShown(): readonly ScanId[] {
    return this.#shown.finishedShown;
  }

  follow(state: FolderScanState): void {
    if (state.task.kind !== "adding" || state.task.startedBy !== "page") {
      return;
    }
    this.#shown.markFinishedShown(state);
    if (!this.#shown.takes(state)) {
      return;
    }
    if (this.latest === undefined || state.scan > this.latest) {
      this.wasSeenRunning = false;
    }
    this.latest = state.scan;
    this.#show(state.task);
  }

  heardAll(states: readonly FolderScanState[]): void {
    if (this.#shown.isRunningMissingFrom(states)) {
      this.beingAdded = undefined;
      this.outcome = IDLE;
    }
  }

  dismiss(): void {
    this.outcome = IDLE;
  }

  #show({ beingAdded, step }: Adding): void {
    switch (step.kind) {
      case "running":
        this.wasSeenRunning = true;
        this.beingAdded = beingAdded ?? undefined;
        this.outcome =
          beingAdded === null && isNothingFound(step.count)
            ? { kind: "adding" }
            : stepOf(step.count);
        return;
      case "finished":
        this.beingAdded = undefined;
        this.outcome = { kind: "scanned", scan: step.result };
        return;
      case "failed":
        this.beingAdded = undefined;
        this.outcome = IDLE;
        return;
    }
  }
}
