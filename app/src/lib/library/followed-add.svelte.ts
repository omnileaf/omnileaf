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
type Importing = Extract<ScanTask, { kind: "importing" }>;

const IDLE: FolderOutcome = { kind: "idle" };

export function addingOutcome({ beingAdded, step }: Adding): FolderOutcome {
  switch (step.kind) {
    case "running":
      return beingAdded === null && isNothingFound(step.count)
        ? { kind: "adding" }
        : stepOf(step.count);
    case "finished":
      return { kind: "scanned", scan: step.result };
    case "failed":
      return IDLE;
  }
}

export function importingOutcome({ step }: Importing): FolderOutcome {
  switch (step.kind) {
    case "queued":
      return { kind: "adding" };
    case "running":
      return stepOf(step.count);
    case "finished":
      return { kind: "scanned", scan: step.result };
    case "failed":
    case "cancelled":
      return IDLE;
  }
}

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
    const isResultLost =
      this.outcome.kind === "scanned" &&
      !states.some((state) => state.scan === this.latest);
    if (this.#shown.isRunningMissingFrom(states) || isResultLost) {
      this.beingAdded = undefined;
      this.outcome = IDLE;
    }
  }

  dismiss(): void {
    this.outcome = IDLE;
  }

  #show(task: Adding): void {
    if (task.step.kind === "running") {
      this.wasSeenRunning = true;
      this.beingAdded = task.beingAdded ?? undefined;
    } else {
      this.beingAdded = undefined;
    }
    this.outcome = addingOutcome(task);
  }
}
