import { FolderX, Lock, type LucideIcon, TriangleAlert } from "@lucide/svelte";

import type {
  FolderScan,
  FolderScanState,
  IpcErrorCode,
} from "#lib/ipc/bindings.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import type { AddFolder } from "./add-folder";
import { type FolderScanFollower, isFinished, isNewer } from "./folder-scans";
import { followScan, type ScanStep, toScanStep } from "./scan-step";

export type FolderOutcome =
  | { readonly kind: "idle" }
  | { readonly kind: "adding" }
  | ScanStep
  | { readonly kind: "scanned"; readonly scan: FolderScan };

export interface FailureCopy {
  readonly icon: LucideIcon;
  readonly title: () => string;
  readonly body: () => string;
}

interface Failure extends FailureCopy {
  readonly retry: (() => string) | undefined;
}

export const FOLDER_UNREADABLE: FailureCopy = {
  icon: Lock,
  title: m.library_folder_unreadable_title,
  body: m.library_folder_unreadable_body,
};

export const FOLDER_CHOOSER_MISSING: FailureCopy = {
  icon: FolderX,
  title: m.library_folder_chooser_missing_title,
  body: m.library_folder_chooser_missing_body,
};

const ADDING_FAILED: Failure = {
  icon: TriangleAlert,
  title: m.library_add_folder_failed_title,
  body: m.library_add_folder_failed_body,
  retry: m.library_add_folder_try_again,
};

const FAILURES = {
  folderUnreadable: {
    ...FOLDER_UNREADABLE,
    retry: m.library_choose_another_folder,
  },
  folderPickerUnavailable: {
    icon: FolderX,
    title: m.library_folder_picker_unavailable_title,
    body: m.library_folder_picker_unavailable_body,
    retry: undefined,
  },
  folderChooserMissing: {
    ...FOLDER_CHOOSER_MISSING,
    retry: m.library_add_folder_try_again,
  },
  folderNotFound: ADDING_FAILED,
  folderAlreadyInLibrary: ADDING_FAILED,
  homeFolderKept: ADDING_FAILED,
  clipboardUnavailable: ADDING_FAILED,
  browserUnavailable: ADDING_FAILED,
  fileManagerUnavailable: ADDING_FAILED,
  systemSettingsUnavailable: ADDING_FAILED,
  defaultViewerUnavailable: ADDING_FAILED,
  noCrashReport: ADDING_FAILED,
  crashReportUnavailable: ADDING_FAILED,
  developmentBuildOnly: ADDING_FAILED,
  seriesNotFound: ADDING_FAILED,
  searchTooLong: ADDING_FAILED,
  cursorForAnotherList: ADDING_FAILED,
  bookNotFound: ADDING_FAILED,
  bookUnreadable: ADDING_FAILED,
  bookNotConnected: ADDING_FAILED,
  bookTypeUnsupported: ADDING_FAILED,
  fileTypeRead: ADDING_FAILED,
  bookmarksNotKept: ADDING_FAILED,
  labelsNotKept: ADDING_FAILED,
  detailsNotKept: ADDING_FAILED,
  reportNotSaved: ADDING_FAILED,
  relayUnreachable: ADDING_FAILED,
  relayRateLimited: ADDING_FAILED,
  relayBusy: ADDING_FAILED,
  replyAddressInvalid: ADDING_FAILED,
  reportRefused: ADDING_FAILED,
  appLockUnavailable: ADDING_FAILED,
  updateCheckUnavailable: ADDING_FAILED,
  internal: ADDING_FAILED,
} satisfies Record<IpcErrorCode, Failure>;

export interface FolderBeingAdded {
  readonly name: string;
  readonly location: string;
}

export type MayPick = () => Promise<boolean>;

const ALWAYS_PICK: MayPick = () => Promise.resolve(true);

const LAST_REVISION = Number.MAX_SAFE_INTEGER;

export class FolderAdding implements FolderScanFollower {
  outcome: FolderOutcome = $state({ kind: "idle" });
  beingAdded: FolderBeingAdded | undefined = $state();
  isFollowedFromElsewhere = $state(false);
  #failure: Notice | undefined;
  readonly #finishedSeen: number[] = [];
  #shown: Pick<FolderScanState, "scan" | "revision"> | undefined;
  #own: { scan?: number } | undefined;

  constructor(
    private readonly addFolder: AddFolder,
    private readonly notices: () => Notices,
    private readonly onFinished: () => void = () => {},
    private readonly mayPick: MayPick = ALWAYS_PICK,
  ) {}

  get isAdding(): boolean {
    return (
      this.outcome.kind === "adding" ||
      this.outcome.kind === "finding" ||
      this.outcome.kind === "reading"
    );
  }

  get finishedSeen(): readonly number[] {
    return this.#finishedSeen;
  }

  follow(state: FolderScanState): void {
    if (state.task.kind !== "adding") {
      return;
    }
    if (
      isFinished(state.step) &&
      (this.#own !== undefined || isNewer(state, this.#shown))
    ) {
      this.#finishedSeen.push(state.scan);
    }
    if (this.#own !== undefined) {
      this.#own.scan = state.scan;
      return;
    }
    if (!isNewer(state, this.#shown)) {
      return;
    }
    this.#shown = state;
    this.isFollowedFromElsewhere = true;
    this.#show(state);
  }

  #show({ step, beingAdded }: FolderScanState): void {
    this.beingAdded = isFinished(step) ? undefined : (beingAdded ?? undefined);
    switch (step.kind) {
      case "started":
        this.outcome = { kind: "adding" };
        return;
      case "running":
        this.outcome =
          step.progress.stage === "adding"
            ? { kind: "adding" }
            : toScanStep(step.progress);
        return;
      case "added":
        this.outcome = { kind: "scanned", scan: step.scan };
        this.onFinished();
        return;
      case "rescanned":
      case "failed":
        this.outcome = { kind: "idle" };
        return;
    }
  }

  async add(): Promise<void> {
    if (await this.mayPick()) {
      await this.addWith(this.addFolder);
    }
  }

  async addWith(addFolder: AddFolder): Promise<void> {
    const own: { scan?: number } = {};
    this.#own = own;
    this.isFollowedFromElsewhere = false;
    try {
      await this.#addOwn(addFolder);
    } finally {
      this.#own = undefined;
      if (own.scan !== undefined) {
        this.#shown = { scan: own.scan, revision: LAST_REVISION };
      }
    }
  }

  async #addOwn(addFolder: AddFolder): Promise<void> {
    this.outcome = { kind: "adding" };
    const follow = followScan(
      () => this.isAdding,
      (step) => {
        this.outcome = step;
      },
    );
    const result = await addFolder((progress) => {
      if (progress.stage === "adding" && this.isAdding) {
        this.beingAdded = { name: progress.name, location: progress.location };
      }
      follow(progress);
    });
    this.beingAdded = undefined;
    if (result.status === "error") {
      this.outcome = { kind: "idle" };
      this.#failure = this.#failureNotice(result.error.code);
      this.notices().show(this.#failure);
      this.onFinished();
      return;
    }
    this.withdrawFailure();
    if (result.data === null) {
      this.outcome = { kind: "idle" };
      return;
    }
    this.outcome = { kind: "scanned", scan: result.data };
    this.onFinished();
  }

  dismiss(): void {
    this.outcome = { kind: "idle" };
  }

  withdrawFailure(): void {
    if (this.#failure !== undefined) {
      this.notices().withdraw(this.#failure);
    }
  }

  #failureNotice(code: IpcErrorCode): Notice {
    const { icon, title, body, retry }: Failure = FAILURES[code];
    const notice: Notice = {
      tone: "warning",
      icon,
      title: title(),
      body: body(),
    };
    if (retry === undefined) {
      return notice;
    }
    return {
      ...notice,
      action: {
        label: retry(),
        run: () => {
          void this.add();
        },
      },
    };
  }
}
