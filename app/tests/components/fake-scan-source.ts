import type {
  FolderScanState,
  LibraryFolder,
  ScanEnded,
  ScanFailure,
} from "#lib/ipc/bindings.ts";
import {
  type FakeAdded,
  FakeFolderScans,
  type FakeRescanned,
  type FakeScanEnded,
  type FakeScanState,
  type ScanReport,
} from "#lib/ipc/fake-folder-scans.ts";
import type { AddFolder } from "#lib/library/add-folder.ts";
import type {
  FolderScanSource,
  Heard,
  ScanId,
} from "#lib/library/folder-scans.ts";
import type { RescanFolder } from "#lib/library/rescan-folder.ts";

type Listener = (heard: Heard) => void;

function asSent(state: FakeScanState): FolderScanState {
  return state as FolderScanState;
}

function asEnded(ended: FakeScanEnded): ScanEnded {
  return ended as ScanEnded;
}

export class FakeScanSource implements FolderScanSource {
  readonly #listeners = new Set<Listener>();
  readonly scans = new FakeFolderScans((state) => {
    for (const listener of this.#listeners) {
      listener({ kind: "one", state: asSent(state) });
    }
  });

  readonly read = (): Promise<readonly FolderScanState[]> =>
    Promise.resolve(this.scans.list().map(asSent));

  readonly listen = (listener: Listener): Promise<() => void> =>
    this.listenTo(listener);

  protected listenTo(listener: Listener): Promise<() => void> {
    this.#listeners.add(listener);
    return Promise.resolve(() => {
      this.#listeners.delete(listener);
    });
  }

  readonly forget = (scans: ScanId[]): Promise<void> => {
    this.scans.forget(scans);
    return Promise.resolve();
  };

  tellAll(): void {
    const states = this.scans.list().map(asSent);
    for (const listener of this.#listeners) {
      listener({ kind: "all", states });
    }
  }

  clear(): void {
    this.scans.clear();
    this.#listeners.clear();
  }

  adding(
    read: (report: ScanReport) => Promise<FakeAdded | ScanFailure>,
  ): AddFolder {
    return async () => ({
      status: "ok",
      data: asEnded(await this.scans.add("untilForgotten", read)),
    });
  }

  rescanning(
    read: (
      id: LibraryFolder["id"],
      report: ScanReport,
    ) => Promise<FakeRescanned | ScanFailure>,
  ): RescanFolder {
    return async (id) => ({
      status: "ok",
      data: asEnded(
        await this.scans.rescan(id, "untilForgotten", (report) =>
          read(id, report),
        ),
      ),
    });
  }
}
