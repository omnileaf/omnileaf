import {
  commands,
  events,
  type FolderScanState,
  type ScanStep,
} from "#lib/ipc/bindings.ts";

export interface FolderScanSource {
  readonly read: () => Promise<readonly FolderScanState[]>;
  readonly listen: (
    onState: (state: FolderScanState) => void,
  ) => Promise<() => void>;
  readonly forget: (scans: number[]) => Promise<void>;
}

export interface FolderScanFollower {
  follow(state: FolderScanState): void;
  readonly finishedSeen: readonly number[];
}

export const CORE_FOLDER_SCANS: FolderScanSource = {
  read: () => commands.libraryFolderScans(),
  listen: (onState) =>
    events.folderScanState.listen((event) => {
      onState(event.payload);
    }),
  forget: (scans) => commands.forgetFolderScans(scans),
};

export function isFinished(step: ScanStep): boolean {
  return step.kind !== "started" && step.kind !== "running";
}

export function isNewer(
  state: FolderScanState,
  shown: Pick<FolderScanState, "scan" | "revision"> | undefined,
): boolean {
  return (
    shown === undefined ||
    state.scan > shown.scan ||
    (state.scan === shown.scan && state.revision > shown.revision)
  );
}

export function followFolderScans(
  source: FolderScanSource,
  followers: readonly FolderScanFollower[],
  ready: Promise<unknown>,
): () => void {
  let wasStopped = false;
  const isStopped = (): boolean => wasStopped;
  let stopListening: (() => void) | undefined;

  function follow(state: FolderScanState): void {
    if (isStopped()) {
      return;
    }
    for (const follower of followers) {
      follower.follow(state);
    }
  }

  async function start(): Promise<void> {
    await ready;
    if (isStopped()) {
      return;
    }
    const stop = await source.listen(follow);
    if (isStopped()) {
      stop();
      return;
    }
    stopListening = stop;
    for (const state of await source.read()) {
      follow(state);
    }
  }

  start().catch((error: unknown) => {
    reportError(error);
  });

  return () => {
    wasStopped = true;
    stopListening?.();
    const seen = followers.flatMap((follower) => follower.finishedSeen);
    if (seen.length > 0) {
      source.forget(seen).catch((error: unknown) => {
        reportError(error);
      });
    }
  };
}
