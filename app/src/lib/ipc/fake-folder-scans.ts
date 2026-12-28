import type {
  FileChanges,
  FolderScan,
  ResultKept,
  ScanCount,
  ScanFailure,
  StartedBy,
} from "./bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";

type Answered<Name extends keyof FakeBackend> = Awaited<
  ReturnType<FakeBackend[Name]>
>;

export type FakeScanState = Answered<"libraryFolderScans">[number];
export type FakeScanEnded = Answered<"linkLibraryFolder">;

type Task = FakeScanState["task"];
type Adding = Extract<Task, { kind: "adding" }>;
type Rescanning = Extract<Task, { kind: "rescanning" }>;
type Importing = Extract<Task, { kind: "importing" }>;
type Ended<Step> = Exclude<Step, { kind: "running" }>;
export type FakeAdded = Extract<Adding["step"], { kind: "finished" }>["result"];
export type FakeRescanned = Extract<
  Rescanning["step"],
  { kind: "finished" }
>["result"];

export type ScanProgress =
  | {
      readonly stage: "adding";
      readonly name: string;
      readonly location: string;
    }
  | ScanCount;

export type ScanReport = (progress: ScanProgress) => Promise<void>;

interface Entry {
  state: FakeScanState;
  readonly kept: ResultKept;
}

const NOTHING_FOUND_YET = {
  kind: "running",
  count: { stage: "finding", found: 0 },
} as const;

function endOf<Result extends object>(
  read: Result | ScanFailure,
):
  | { kind: "finished"; result: Result }
  | { kind: "failed"; failure: ScanFailure } {
  return typeof read === "string"
    ? { kind: "failed", failure: read }
    : { kind: "finished", result: read };
}

export class FakeFolderScans {
  #entries: Entry[] = [];
  #lastScan = 0;
  #lastRevision = 0;

  #leavesCountsOut: () => boolean = () => false;

  constructor(
    private readonly tell: (state: FakeScanState) => void | Promise<void>,
  ) {}

  leaveCountsOutWhile(leavesCountsOut: () => boolean): void {
    this.#leavesCountsOut = leavesCountsOut;
  }

  #told(state: FakeScanState): FakeScanState {
    return this.#leavesCountsOut() ? uncountedScanState(state) : state;
  }

  readonly list = (): FakeScanState[] =>
    this.#entries.map((entry) => this.#told(entry.state));

  async retell(): Promise<void> {
    for (const entry of this.#entries) {
      this.#lastRevision += 1;
      entry.state = { ...entry.state, revision: this.#lastRevision };
      await this.tell(this.#told(entry.state));
    }
  }

  readonly forget = (scans: readonly number[]): undefined => {
    this.#entries = this.#entries.filter(
      ({ state }) => isUnderway(state.task) || !scans.includes(state.scan),
    );
    return undefined;
  };

  async startImport(
    beingAdded: Importing["beingAdded"],
    step: Importing["step"],
  ): Promise<number> {
    return this.#start(
      { kind: "importing", beingAdded, folder: null, step },
      "untilForgotten",
    );
  }

  async finishImport(scan: number, result: FakeAdded): Promise<void> {
    await this.#change(scan, (task) =>
      task.kind === "importing"
        ? { ...task, step: { kind: "finished", result } }
        : task,
    );
  }

  readonly cancelImport = async (scan: number): Promise<null> => {
    const wasCounting = this.#entries.some(
      ({ state }) =>
        state.scan === scan &&
        state.task.kind === "importing" &&
        state.task.step.kind === "running",
    );
    await this.#change(scan, (task) =>
      task.kind === "importing"
        ? { ...task, step: { kind: "cancelled" } }
        : task,
    );
    if (wasCounting) {
      await this.#startNextImport();
    }
    return null;
  };

  /** The engine counts one import at a time, so the first one waiting starts once the one counting ends. */
  async #startNextImport(): Promise<void> {
    const next = this.#entries.find(
      ({ state }) =>
        state.task.kind === "importing" && state.task.step.kind === "queued",
    );
    if (next !== undefined) {
      await this.#change(next.state.scan, (task) => ({
        ...task,
        step: NOTHING_FOUND_YET,
      }));
    }
  }

  clear(): void {
    this.#entries = [];
  }

  async add(
    kept: ResultKept,
    read: (report: ScanReport) => Promise<FakeAdded | ScanFailure>,
    startedBy: StartedBy = "page",
  ): Promise<FakeScanEnded> {
    const scan = await this.#start(
      { kind: "adding", startedBy, beingAdded: null, step: NOTHING_FOUND_YET },
      kept,
    );
    const ended = endOf(
      await read(async (progress) => {
        await this.#change(scan, (task) =>
          task.kind === "adding" ? addingWith(task, progress) : task,
        );
      }),
    );
    await this.#change(scan, (task) =>
      task.kind === "adding" ? { ...task, step: ended } : task,
    );
    return endedAs(scan, ended);
  }

  async rescan(
    folder: string,
    kept: ResultKept,
    read: (report: ScanReport) => Promise<FakeRescanned | ScanFailure>,
  ): Promise<FakeScanEnded> {
    const scan = await this.#start(
      { kind: "rescanning", folder, step: NOTHING_FOUND_YET },
      kept,
    );
    const ended = endOf(
      await read(async (progress) => {
        if (progress.stage !== "adding") {
          await this.#change(scan, (task) => ({
            ...task,
            step: { kind: "running", count: progress },
          }));
        }
      }),
    );
    await this.#change(scan, (task) =>
      task.kind === "rescanning" ? { ...task, step: ended } : task,
    );
    return endedAs(scan, ended);
  }

  async #start(task: Task, kept: ResultKept): Promise<number> {
    this.#entries = this.#entries.filter(
      ({ state }) => isUnderway(state.task) || !isSameWork(state.task, task),
    );
    this.#lastScan += 1;
    const entry: Entry = {
      state: { scan: this.#lastScan, revision: 0, task },
      kept,
    };
    this.#entries.push(entry);
    await this.#change(this.#lastScan, (started) => started);
    return this.#lastScan;
  }

  async #change(scan: number, change: (task: Task) => Task): Promise<void> {
    const entry = this.#entries.find(
      (kept) => kept.state.scan === scan && isUnderway(kept.state.task),
    );
    if (entry === undefined) {
      return;
    }
    this.#lastRevision += 1;
    entry.state = {
      ...entry.state,
      revision: this.#lastRevision,
      task: change(entry.state.task),
    };
    const told = entry.state;
    if (!isUnderway(told.task) && entry.kept === "never") {
      this.#entries = this.#entries.filter((kept) => kept !== entry);
    }
    await this.tell(this.#told(told));
  }
}

function isUnderway({ step }: Task): boolean {
  return step.kind === "running" || step.kind === "queued";
}

function addingWith(task: Adding, progress: ScanProgress): Adding {
  return progress.stage === "adding"
    ? {
        ...task,
        beingAdded: { name: progress.name, location: progress.location },
      }
    : { ...task, step: { kind: "running", count: progress } };
}

function isSameWork(kept: Task, started: Task): boolean {
  if (kept.kind === "importing" || started.kind === "importing") {
    return false;
  }
  return kept.kind === "rescanning" && started.kind === "rescanning"
    ? kept.folder === started.folder
    : kept.kind === started.kind;
}

function endedAs(scan: number, ended: Ended<Task["step"]>): FakeScanEnded {
  return {
    scan,
    failure: ended.kind === "failed" ? ended.failure : null,
  };
}

function uncounted(count: number | null): number | null {
  return count === 0 ? 0 : null;
}

function uncountedCount(count: ScanCount): ScanCount {
  if (count.stage === "finding") {
    return { ...count, found: uncounted(count.found) };
  }
  return count.total === 0 ? count : { ...count, scanned: null, total: null };
}

type SkippedTypes = NonNullable<FolderScan["skippedTypes"]>;

function uncountedTypes(skipped: SkippedTypes): SkippedTypes {
  return skipped.map((type) => ({
    ...type,
    files: uncounted(type.files),
    firstLocations: [],
  }));
}

function uncountedScan(scan: FakeAdded): FakeAdded {
  return {
    ...scan,
    series: uncounted(scan.series),
    books: uncounted(scan.books),
    unreadableBooks: uncounted(scan.unreadableBooks),
    unsupportedBooks: uncounted(scan.unsupportedBooks),
    unreadableFolders: uncounted(scan.unreadableFolders),
    ...(scan.skippedTypes === undefined
      ? {}
      : { skippedTypes: uncountedTypes(scan.skippedTypes) }),
  };
}

function uncountedChanges(changes: FileChanges): FileChanges {
  return {
    ...changes,
    added: uncounted(changes.added),
    updated: uncounted(changes.updated),
    moved: uncounted(changes.moved),
    removed: uncounted(changes.removed),
    unreadableBooks: uncounted(changes.unreadableBooks),
    unsupportedBooks: uncounted(changes.unsupportedBooks),
    unreadableFolders: uncounted(changes.unreadableFolders),
  };
}

function uncountedTask(task: Task): Task {
  switch (task.kind) {
    case "adding": {
      const { step } = task;
      return step.kind === "running"
        ? { ...task, step: { ...step, count: uncountedCount(step.count) } }
        : step.kind === "finished"
          ? { ...task, step: { ...step, result: uncountedScan(step.result) } }
          : task;
    }
    case "importing": {
      const { step } = task;
      return step.kind === "running"
        ? { ...task, step: { ...step, count: uncountedCount(step.count) } }
        : step.kind === "finished"
          ? { ...task, step: { ...step, result: uncountedScan(step.result) } }
          : task;
    }
    case "rescanning": {
      const { step } = task;
      if (step.kind === "running") {
        return {
          ...task,
          step: { ...step, count: uncountedCount(step.count) },
        };
      }
      return step.kind === "finished" &&
        step.result.outcome.kind === "rescanned"
        ? {
            ...task,
            step: {
              ...step,
              result: {
                ...step.result,
                ...(step.result.skippedTypes === undefined
                  ? {}
                  : { skippedTypes: uncountedTypes(step.result.skippedTypes) }),
                outcome: {
                  kind: "rescanned",
                  ...uncountedChanges(step.result.outcome),
                },
              },
            },
          }
        : task;
    }
  }
}

function uncountedScanState(state: FakeScanState): FakeScanState {
  return { ...state, task: uncountedTask(state.task) };
}
