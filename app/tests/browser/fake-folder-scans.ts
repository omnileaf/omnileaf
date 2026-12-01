import type { Page } from "@playwright/test";

import type {
  FolderBeingAdded,
  ScanProgress,
} from "../../src/lib/ipc/bindings.ts";
import {
  emitFakeEvent,
  type FakeBackend,
  type FakeChannel,
} from "./fake-backend.ts";

const FOLDER_SCAN_STATE = "folder-scan-state";

type WireState = Awaited<ReturnType<FakeBackend["libraryFolderScans"]>>[number];

export class FakeFolderScans {
  #page: Page | undefined;
  #states: WireState[] = [];
  #lastScan = 0;
  #lastRevision = 0;

  tellOn(page: Page): void {
    this.#page = page;
    this.#states = [];
  }

  readonly list = (): WireState[] => this.#states;

  readonly forget = (scans: number[]): undefined => {
    this.#states = this.#states.filter(
      (state) => isRunning(state) || !scans.includes(state.scan),
    );
    return undefined;
  };

  async start(task: WireState["task"]): Promise<number> {
    this.#lastScan += 1;
    await this.#tell({
      scan: this.#lastScan,
      revision: 0,
      task,
      step: { kind: "started" },
      beingAdded: null,
    });
    return this.#lastScan;
  }

  async report(
    scan: number,
    channel: FakeChannel<ScanProgress>,
    progress: ScanProgress,
  ): Promise<void> {
    await channel.send(progress);
    const beingAdded: FolderBeingAdded | null =
      progress.stage === "adding"
        ? { name: progress.name, location: progress.location }
        : this.#find(scan).beingAdded;
    await this.#tell({
      ...this.#find(scan),
      step: { kind: "running", progress },
      beingAdded,
    });
  }

  async finish(scan: number, step: WireState["step"]): Promise<void> {
    await this.#tell({ ...this.#find(scan), step, beingAdded: null });
  }

  #find(scan: number): WireState {
    const found = this.#states.find((state) => state.scan === scan);
    if (found === undefined) {
      throw new Error(`no scan ${String(scan)} to report on`);
    }
    return found;
  }

  async #tell(state: WireState): Promise<void> {
    this.#lastRevision += 1;
    const told = { ...state, revision: this.#lastRevision };
    this.#states = [
      ...this.#states.filter((kept) => kept.scan !== state.scan),
      told,
    ];
    if (this.#page === undefined) {
      throw new Error("the fake folder scans have no page to tell");
    }
    await emitFakeEvent(this.#page, FOLDER_SCAN_STATE, told);
  }
}

function isRunning(state: WireState): boolean {
  return state.step.kind === "started" || state.step.kind === "running";
}
