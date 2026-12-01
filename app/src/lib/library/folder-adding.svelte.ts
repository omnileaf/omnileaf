import { FolderX, Lock, type LucideIcon, TriangleAlert } from "@lucide/svelte";

import type {
  FolderBeingAdded,
  FolderScan,
  FolderScanState,
  IpcErrorCode,
  ScanTask,
} from "#lib/ipc/bindings.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import type { AddFolder } from "./add-folder";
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

export type MayPick = () => Promise<boolean>;

type Adding = Extract<ScanTask, { kind: "adding" }>;

const ALWAYS_PICK: MayPick = () => Promise.resolve(true);

export class FolderAdding implements FolderScanFollower {
  beingAdded: FolderBeingAdded | undefined = $state();
  #followed: FolderOutcome = $state({ kind: "idle" });
  #isPicking = $state(false);
  #awaited: ScanId | undefined = $state();
  #latest: ScanId | undefined = $state();
  readonly #shown = new ShownScan();
  #failure: Notice | undefined;

  constructor(
    private readonly addFolder: AddFolder,
    private readonly notices: () => Notices,
    private readonly mayPick: MayPick = ALWAYS_PICK,
  ) {}

  get outcome(): FolderOutcome {
    return this.#isPicking || this.#isAwaiting
      ? { kind: "adding" }
      : this.#followed;
  }

  get isAdding(): boolean {
    const { kind } = this.outcome;
    return kind === "adding" || kind === "finding" || kind === "reading";
  }

  get finishedShown(): readonly ScanId[] {
    return this.#shown.finishedShown;
  }

  get #isAwaiting(): boolean {
    return (
      this.#awaited !== undefined &&
      (this.#latest === undefined || this.#latest < this.#awaited)
    );
  }

  follow(state: FolderScanState): void {
    if (state.task.kind !== "adding" || !this.#shown.takes(state)) {
      return;
    }
    if (this.#latest === undefined || state.scan > this.#latest) {
      this.#isPicking = false;
    }
    this.#latest = state.scan;
    this.#show(state.task);
  }

  #show({ beingAdded, step }: Adding): void {
    switch (step.kind) {
      case "running":
        this.beingAdded = beingAdded ?? undefined;
        this.#followed =
          beingAdded === null && isNothingFound(step.count)
            ? { kind: "adding" }
            : stepOf(step.count);
        return;
      case "finished":
        this.beingAdded = undefined;
        this.withdrawFailure();
        this.#followed = { kind: "scanned", scan: step.result };
        return;
      case "failed":
        this.beingAdded = undefined;
        this.#followed = { kind: "idle" };
        this.#fail(step.failure);
        return;
    }
  }

  async add(): Promise<void> {
    if (await this.mayPick()) {
      await this.addWith(this.addFolder);
    }
  }

  async addWith(addFolder: AddFolder): Promise<void> {
    this.#isPicking = true;
    const result = await addFolder();
    this.#isPicking = false;
    if (result.status === "error") {
      this.#fail(result.error.code);
      return;
    }
    if (result.data !== null) {
      const { scan } = result.data;
      this.#awaited =
        this.#awaited === undefined || scan > this.#awaited
          ? scan
          : this.#awaited;
    }
  }

  dismiss(): void {
    this.#followed = { kind: "idle" };
  }

  withdrawFailure(): void {
    if (this.#failure !== undefined) {
      this.notices().withdraw(this.#failure);
    }
  }

  #fail(code: IpcErrorCode): void {
    this.#failure = this.#failureNotice(code);
    this.notices().show(this.#failure);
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
