import {
  commands,
  events,
  type FolderScanState,
  type ScanCount,
  type ScanTask,
} from "#lib/ipc/bindings.ts";

import type { ScanStep } from "./scan-step";

export type ScanId = FolderScanState["scan"];

export interface FolderScanSource {
  readonly read: () => Promise<readonly FolderScanState[]>;
  readonly listen: (
    onState: (state: FolderScanState) => void,
  ) => Promise<() => void>;
  readonly forget: (scans: ScanId[]) => Promise<void>;
}

export interface FolderScanFollower {
  follow(state: FolderScanState): void;
  readonly finishedShown: readonly ScanId[];
}

export interface Following {
  readonly ready?: Promise<unknown>;
  readonly onEnded?: () => void;
}

export const CORE_FOLDER_SCANS: FolderScanSource = {
  read: () => commands.libraryFolderScans(),
  listen: (onState) =>
    events.folderScanChanged.listen((event) => {
      onState(event.payload);
    }),
  forget: (scans) => commands.forgetFolderScans(scans),
};

export function hasEnded(task: ScanTask): boolean {
  return task.step.kind !== "running";
}

export function isNothingFound(count: ScanCount): boolean {
  return count.stage === "finding" && count.found === 0;
}

export function stepOf(count: ScanCount): ScanStep {
  return count.stage === "finding"
    ? { kind: "finding", found: count.found }
    : { kind: "reading", scanned: count.scanned, total: count.total };
}

export class ShownScan {
  #shown: Pick<FolderScanState, "scan" | "revision"> | undefined;
  readonly #finishedShown: ScanId[] = [];

  get finishedShown(): readonly ScanId[] {
    return this.#finishedShown;
  }

  get latest(): ScanId | undefined {
    return this.#shown?.scan;
  }

  takes(state: FolderScanState): boolean {
    const shown = this.#shown;
    const isNewer =
      shown === undefined ||
      state.scan > shown.scan ||
      (state.scan === shown.scan && state.revision > shown.revision);
    if (!isNewer) {
      return false;
    }
    this.#shown = state;
    if (hasEnded(state.task)) {
      this.#finishedShown.push(state.scan);
    }
    return true;
  }
}

export function followFolderScans(
  source: FolderScanSource,
  followers: readonly FolderScanFollower[],
  { ready = Promise.resolve(), onEnded }: Following = {},
): () => void {
  let wasStopped = false;
  const isStopped = (): boolean => wasStopped;
  let stopListening: (() => void) | undefined;

  function follow(state: FolderScanState): void {
    for (const follower of followers) {
      follower.follow(state);
    }
  }

  function followLive(state: FolderScanState): void {
    if (isStopped()) {
      return;
    }
    follow(state);
    if (hasEnded(state.task)) {
      onEnded?.();
    }
  }

  async function start(): Promise<void> {
    await ready;
    if (isStopped()) {
      return;
    }
    const stop = await source.listen(followLive);
    if (isStopped()) {
      stop();
      return;
    }
    stopListening = stop;
    const states = await source.read();
    if (isStopped()) {
      return;
    }
    states.forEach(follow);
    if (states.some((state) => hasEnded(state.task))) {
      onEnded?.();
    }
  }

  start().catch((error: unknown) => {
    reportError(error);
  });

  return () => {
    wasStopped = true;
    stopListening?.();
    const shown = followers.flatMap((follower) => follower.finishedShown);
    if (shown.length > 0) {
      source.forget(shown).catch((error: unknown) => {
        reportError(error);
      });
    }
  };
}
