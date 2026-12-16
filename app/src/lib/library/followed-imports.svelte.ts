import { SvelteMap, SvelteSet } from "svelte/reactivity";

import type {
  FolderBeingAdded,
  FolderScan,
  FolderScanState,
  LibraryFolder,
  ScanFailure,
  ScanTask,
} from "#lib/ipc/bindings.ts";

import { type ScanId, hasEnded, stepOf } from "./folder-scans";
import type { ScanStep } from "./scan-step";

type ImportTask = Extract<ScanTask, { kind: "importing" }>;
type ImportState = FolderScanState & { readonly task: ImportTask };

export type ImportProgress = ScanStep | { readonly kind: "queued" };

export interface PendingImport {
  readonly scan: ScanId;
  readonly beingAdded: FolderBeingAdded;
  readonly progress: ImportProgress;
}

export interface ImportResult {
  readonly scan: ScanId;
  readonly result: FolderScan;
}

export class FollowedImports {
  readonly #states = new SvelteMap<ScanId, ImportState>();
  readonly #dismissed = new SvelteSet<ScanId>();
  readonly #held = new SvelteSet<ScanId>();

  get pending(): readonly PendingImport[] {
    const pending: PendingImport[] = [];
    for (const { scan, task } of this.#states.values()) {
      const { beingAdded, step } = task;
      if (
        !this.#dismissed.has(scan) &&
        (step.kind === "queued" || step.kind === "running")
      ) {
        pending.push({
          scan,
          beingAdded,
          progress: step.kind === "queued" ? step : stepOf(step.count),
        });
      }
    }
    return pending.sort((left, right) => left.scan - right.scan);
  }

  get results(): readonly ImportResult[] {
    return [...this.#states.values()].flatMap(({ scan, task }) =>
      task.step.kind === "finished" && !this.#dismissed.has(scan)
        ? [{ scan, result: task.step.result }]
        : [],
    );
  }

  get finishedShown(): readonly ScanId[] {
    return [...this.#states.values()]
      .filter(({ scan, task }) => hasEnded(task) && !this.#held.has(scan))
      .map(({ scan }) => scan);
  }

  hiddenFolder(
    id: LibraryFolder["id"],
    isHidden: (scan: ScanId) => boolean,
  ): boolean {
    return [...this.#states.values()].some(
      ({ scan, task }) =>
        task.folder === id && (!hasEnded(task) || isHidden(scan)),
    );
  }

  folderOf(scan: ScanId): LibraryFolder["id"] | undefined {
    return this.#states.get(scan)?.task.folder ?? undefined;
  }

  follow(state: FolderScanState): ScanFailure | undefined {
    if (state.task.kind !== "importing") {
      return undefined;
    }
    const before = this.#states.get(state.scan);
    if (before !== undefined && state.revision <= before.revision) {
      return undefined;
    }
    this.#states.set(state.scan, { ...state, task: state.task });
    return state.task.step.kind === "failed"
      ? state.task.step.failure
      : undefined;
  }

  dismiss(scan: ScanId): void {
    this.#dismissed.add(scan);
  }

  hold(scan: ScanId): void {
    this.#held.add(scan);
  }

  release(scan: ScanId): void {
    this.#held.delete(scan);
  }
}
