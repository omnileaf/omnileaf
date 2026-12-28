import {
  commands,
  events,
  type FolderScanState,
  type ScanCount,
  type ScanTask,
} from "#lib/ipc/bindings.ts";

import type { ScanStep } from "./scan-step";

export type ScanId = FolderScanState["scan"];

export type Heard =
  | { readonly kind: "one"; readonly state: FolderScanState }
  | { readonly kind: "all"; readonly states: readonly FolderScanState[] };

export interface FolderScanSource {
  readonly read: () => Promise<readonly FolderScanState[]>;
  readonly listen: (onHeard: (heard: Heard) => void) => Promise<() => void>;
  readonly forget: (scans: ScanId[]) => Promise<void>;
}

export interface FolderScanFollower {
  follow(state: FolderScanState): void;
  heardAll(states: readonly FolderScanState[]): void;
  readonly finishedShown: readonly ScanId[];
}

export interface Following {
  readonly ready?: Promise<unknown>;
  readonly onListenSettled?: (
    status: "listening" | "failed",
  ) => Promise<unknown>;
  readonly onReplaced?: () => void;
  readonly onEnded?: (states: readonly FolderScanState[]) => void;
}

function isScanState(payload: unknown): payload is FolderScanState {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "scan" in payload &&
    "revision" in payload &&
    "task" in payload
  );
}

export function oneHeard(payload: unknown): Heard | undefined {
  return isScanState(payload) ? { kind: "one", state: payload } : undefined;
}

export function allHeard(payload: unknown): Heard | undefined {
  return Array.isArray(payload) && payload.every(isScanState)
    ? { kind: "all", states: payload }
    : undefined;
}

function heardOnly(onHeard: (heard: Heard) => void) {
  return (heard: Heard | undefined): void => {
    if (heard !== undefined) {
      onHeard(heard);
    }
  };
}

export const CORE_FOLDER_SCANS: FolderScanSource = {
  read: () => commands.libraryFolderScans(),
  listen: async (onHeard) => {
    const hear = heardOnly(onHeard);
    const stopOne = await events.folderScanChanged.listen((event) => {
      hear(oneHeard(event.payload));
    });
    try {
      const stopAll = await events.folderScansReplaced.listen((event) => {
        hear(allHeard(event.payload));
      });
      return () => {
        stopOne();
        stopAll();
      };
    } catch (error) {
      stopOne();
      throw error;
    }
  },
  forget: (scans) => commands.forgetFolderScans(scans),
};

/** The same scans, each heard only once the page may move. */
export function scansOnceMovable(
  source: FolderScanSource,
  untilMovable: () => Promise<void>,
): FolderScanSource {
  return {
    read: async () => {
      const states = await source.read();
      await untilMovable();
      return states;
    },
    listen: (onHeard) =>
      source.listen((heard) => {
        void untilMovable().then(() => {
          onHeard(heard);
        });
      }),
    forget: source.forget,
  };
}

export function hasEnded(task: ScanTask): boolean {
  return task.step.kind !== "running" && task.step.kind !== "queued";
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
  #latest: FolderScanState | undefined;
  readonly #finishedShown: ScanId[] = [];

  get finishedShown(): readonly ScanId[] {
    return this.#finishedShown;
  }

  get latest(): ScanId | undefined {
    return this.#latest?.scan;
  }

  takes(state: FolderScanState): boolean {
    const latest = this.#latest;
    const isNewer =
      latest === undefined ||
      state.scan > latest.scan ||
      (state.scan === latest.scan && state.revision > latest.revision);
    if (isNewer) {
      this.#latest = state;
    }
    return isNewer;
  }

  markFinishedShown(state: FolderScanState): void {
    if (hasEnded(state.task) && !this.#finishedShown.includes(state.scan)) {
      this.#finishedShown.push(state.scan);
    }
  }

  isMissingFrom(states: readonly FolderScanState[]): boolean {
    const latest = this.latest;
    return (
      latest !== undefined && !states.some((state) => state.scan === latest)
    );
  }

  isRunningMissingFrom(states: readonly FolderScanState[]): boolean {
    const latest = this.#latest;
    return (
      latest !== undefined &&
      !hasEnded(latest.task) &&
      this.isMissingFrom(states)
    );
  }
}

export function followFolderScans(
  source: FolderScanSource,
  followers: readonly FolderScanFollower[],
  {
    ready = Promise.resolve(),
    onListenSettled,
    onReplaced,
    onEnded,
  }: Following = {},
): () => void {
  let wasStopped = false;
  const isStopped = (): boolean => wasStopped;
  let stopListening: (() => void) | undefined;
  let liveBeforeRead: Map<ScanId, FolderScanState> | undefined = new Map();

  function follow(state: FolderScanState): void {
    for (const follower of followers) {
      follower.follow(state);
    }
  }

  function followAll(
    states: readonly FolderScanState[],
    current: readonly FolderScanState[] = states,
  ): void {
    states.forEach(follow);
    for (const follower of followers) {
      follower.heardAll(current);
    }
  }

  function completedFrom(states: readonly FolderScanState[]): void {
    const ended = states.filter((state) => hasEnded(state.task));
    if (ended.length > 0) {
      onEnded?.(ended);
    }
  }

  function followLive(heard: Heard): void {
    if (isStopped()) {
      return;
    }
    if (heard.kind === "all") {
      liveBeforeRead = undefined;
      followAll(heard.states);
      if (onReplaced === undefined) {
        completedFrom(heard.states);
      } else {
        onReplaced();
      }
      return;
    }
    const previous = liveBeforeRead?.get(heard.state.scan);
    if (previous === undefined || previous.revision < heard.state.revision) {
      liveBeforeRead?.set(heard.state.scan, heard.state);
    }
    follow(heard.state);
    if (hasEnded(heard.state.task)) {
      onEnded?.([heard.state]);
    }
  }

  async function start(): Promise<void> {
    await ready;
    if (isStopped()) {
      return;
    }
    let stop: () => void;
    try {
      stop = await source.listen(followLive);
    } catch (error) {
      if (!isStopped()) {
        await onListenSettled?.("failed");
      }
      throw error;
    }
    if (isStopped()) {
      stop();
      return;
    }
    stopListening = stop;
    await onListenSettled?.("listening");
    if (isStopped()) {
      return;
    }
    const states = await source.read();
    const current = liveBeforeRead;
    liveBeforeRead = undefined;
    if (isStopped() || current === undefined) {
      return;
    }
    const newlyRead = states.filter((state) => {
      const live = current.get(state.scan);
      return live === undefined || live.revision < state.revision;
    });
    for (const state of newlyRead) {
      current.set(state.scan, state);
    }
    followAll(newlyRead, [...current.values()]);
    completedFrom(newlyRead);
  }

  start().catch((error: unknown) => {
    liveBeforeRead = undefined;
    reportError(error);
  });

  return () => {
    wasStopped = true;
    liveBeforeRead = undefined;
    stopListening?.();
    const shown = followers.flatMap((follower) => follower.finishedShown);
    if (shown.length > 0) {
      source.forget(shown).catch((error: unknown) => {
        reportError(error);
      });
    }
  };
}
