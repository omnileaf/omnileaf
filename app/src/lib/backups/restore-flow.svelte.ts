import { CircleCheck } from "@lucide/svelte";

import { assertNever } from "#lib/assert-never.ts";
import type {
  BackupWork,
  BackupWorkOutcome,
  ChosenBackup,
  commands,
  FolderToLink,
  HomeBackupChosen,
  RecentId,
  Refusal,
  RestoreOutcome,
  RestorePreview,
  SafetyCopyId,
  UndoOutcome,
} from "#lib/ipc/bindings.ts";
import { failureNotice, MAY_LAPSE } from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import { namedDay } from "./backup-dates.ts";
import {
  type EndedWork,
  isFailure,
  type PageBackupWork,
  UNFOLLOWED_WORK,
} from "./backup-work.svelte.ts";
import {
  refusalWords,
  undoLosesWords,
  unfinishedRestoreWords,
} from "./backup-words.ts";

export type RestoreCommands = Pick<
  typeof commands,
  | "chooseBackup"
  | "chooseRecentBackup"
  | "openSealedBackup"
  | "discardChosenBackup"
  | "restoreBackup"
  | "undoRestore"
> & {
  /** Reads the newest backup an earlier install left in the home folder, which only the first launch offers. */
  readonly chooseAtHome?: (typeof commands)["chooseBackup"];
};

export type RestoreSource =
  | { readonly kind: "file" }
  /** The newest backup an earlier install left in the home folder. */
  | { readonly kind: "home" }
  | { readonly kind: "recent"; readonly id: RecentId };

export type PasswordProblem = "wrong" | "tooLong";

export type RestoreStep =
  | { readonly kind: "idle" }
  | { readonly kind: "choosing"; readonly source: RestoreSource }
  | {
      readonly kind: "password";
      readonly handle: string;
      readonly problem: PasswordProblem | undefined;
      readonly isOpening: boolean;
    }
  | {
      readonly kind: "preview";
      readonly handle: string;
      readonly preview: RestorePreview;
      readonly isRestoring: boolean;
      readonly isSafetyCopy: boolean;
    };

type PreviewStep = Extract<RestoreStep, { kind: "preview" }>;

const IDLE: RestoreStep = { kind: "idle" };

/** The backup that getting one ended with, or nothing when it broke. */
function chosenBackup(outcome: BackupWorkOutcome): ChosenBackup | undefined {
  switch (outcome.kind) {
    case "chosen":
      return outcome.chosen;
    case "chosenAtHome":
      return outcome.home.chosen;
    default:
      return undefined;
  }
}

/** Whether the engine still holds a backup whose restore ended this way, refused before anything changed. */
export function keepsBackup({ kind }: RestoreOutcome): boolean {
  return kind === "bookOpen" || kind === "safetyCopyNotKept";
}

/** Says that an older backup was restored, since the newer ones at home could not be read. */
export function restoredOlderNotice(day: string): Notice {
  return failureNotice(m.backups_restored_older({ day: namedDay(day) }));
}

/** What a page changes about the flow, each left out as Settings has it. */
export interface RestoreManner {
  /** Runs instead of choosing again when a failure's notice offers another try. */
  readonly retry?: (source: RestoreSource) => void;
  /** Whether a failure offers another try at all, which nothing could show once its page is left. */
  readonly offersRetry?: boolean;
  /** Tells why a file was refused in the page's own way, answering false to leave it to the usual words. */
  readonly tellRefusal?: (refusal: Refusal, source: RestoreSource) => boolean;
  /** Tells why a file was refused once its password was given, as `tellRefusal` does before. */
  readonly tellRefusalOnceOpened?: (
    refusal: Refusal,
    source: RestoreSource,
  ) => boolean;
  /** Says that the library was restored in the page's own way, answering nothing to leave it to the usual words. */
  readonly restoredNotice?: () => Notice | undefined;
  /** Keeps a backup whose restore was refused for now previewed, so it can be restored again. */
  readonly keepsRefused?: boolean;
  /** Notes what the newest backup at home was as it arrives for a page that did not ask for it itself. */
  readonly arrivedFromHome?: (home: HomeBackupChosen) => void;
  /** The app's backup work, whose results the page takes on while it is open. */
  readonly works?: PageBackupWork;
}

/** Choosing a backup, its password, the one confirmation, the restore and its Undo. */
export class RestoreFlow {
  step: RestoreStep = $state.raw(IDLE);
  #active = true;
  #retry: Notice | undefined;
  #source: RestoreSource = { kind: "file" };
  #leaveWork: (() => void) | undefined;

  constructor(
    private readonly restore: RestoreCommands,
    private readonly notices: () => Pick<
      Notices,
      "show" | "offerUndo" | "withdraw"
    >,
    private readonly onLibraryChanged: (
      folders?: FolderToLink[],
    ) => Promise<void>,
    private readonly offersUndo: () => boolean,
    private readonly manner: RestoreManner = {},
  ) {}

  get #works(): PageBackupWork {
    return this.manner.works ?? UNFOLLOWED_WORK;
  }

  get isBusy(): boolean {
    return this.step.kind !== "idle";
  }

  get usesSafetyCopy(): boolean {
    return this.step.kind === "preview" && this.step.isSafetyCopy;
  }

  #isActive(): boolean {
    return this.#active;
  }

  get canChoose(): boolean {
    return (
      this.#isActive() &&
      (this.step.kind === "idle" ||
        (this.step.kind === "preview" && !this.step.isRestoring))
    );
  }

  dispose(): void {
    this.#active = false;
    this.#leaveWork?.();
    this.withdrawRetry();
    const step = this.step;
    if (
      step.kind === "password" ||
      (step.kind === "preview" && !step.isRestoring)
    ) {
      this.#letGo(step.handle);
    }
  }

  /** Lets the backup already previewed go only once another file is read, so leaving the picker keeps it. */
  async choose(source: RestoreSource): Promise<void> {
    if (!this.canChoose) {
      return;
    }
    const before = this.step;
    this.withdrawRetry();
    this.#source = source;
    this.step = { kind: "choosing", source };
    const attending = this.#works.attend("gettingFile");
    this.#leaveWork = attending.leave;
    const outcome = await attending.ending(
      this.#chooseFrom(source),
      (answer): BackupWorkOutcome =>
        answer.status === "error"
          ? { kind: "broke" }
          : { kind: "chosen", chosen: answer.data },
    );
    const chosen = chosenBackup(outcome);
    const claim = await attending.claim(isFailure(outcome));
    const wasLeft = chosen?.kind === "cancelled";
    if (before.kind === "preview" && !(wasLeft && this.#isActive())) {
      void this.restore.discardChosenBackup(before.handle);
    }
    if (claim === "elsewhere") {
      this.step = IDLE;
      return;
    }
    if (!this.#isActive()) {
      if (chosen !== undefined && "handle" in chosen) {
        this.#letGo(chosen.handle);
      }
      return;
    }
    if (wasLeft) {
      this.step = before;
      return;
    }
    this.step = IDLE;
    if (chosen?.kind === "givenUp") {
      return;
    }
    if (claim === "letGo") {
      this.#warn(m.backups_choose_again());
      return;
    }
    this.#arrived(outcome);
  }

  #chooseFrom(
    source: RestoreSource,
  ): ReturnType<RestoreCommands["chooseBackup"]> {
    switch (source.kind) {
      case "file":
        return this.restore.chooseBackup();
      case "home":
        return (
          this.restore.chooseAtHome?.() ??
          Promise.resolve({ status: "ok", data: { kind: "cancelled" } })
        );
      case "recent":
        return this.restore.chooseRecentBackup(source.id);
      default:
        return assertNever(source);
    }
  }

  #show(chosen: ChosenBackup): void {
    switch (chosen.kind) {
      case "cancelled":
      case "givenUp":
        return;
      case "refused":
        this.step = IDLE;
        if (this.manner.tellRefusal?.(chosen.refusal, this.#source) !== true) {
          this.#warn(refusalWords(chosen.refusal));
        }
        return;
      case "needsPassword":
        this.step = {
          kind: "password",
          handle: chosen.handle,
          problem: undefined,
          isOpening: false,
        };
        return;
      case "safetyCopy":
      case "preview":
        this.step = {
          kind: "preview",
          isSafetyCopy: chosen.kind === "safetyCopy",
          handle: chosen.handle,
          preview: chosen.preview,
          isRestoring: false,
        };
        return;
      default:
        assertNever(chosen);
    }
  }

  /** Work of the flow's own kind begun before its page was opened, or a backup that arrived with no page to preview it. */
  get toResume(): BackupWork | undefined {
    return this.#isActive() && this.step.kind === "idle"
      ? this.#works.unattended("gettingFile", "restoring", "undoing")
      : undefined;
  }

  /** Goes on with work begun before the page was opened as if the page had begun it, once `getReady` has put the page where its end belongs. */
  async resume(
    work: BackupWork,
    getReady: () => Promise<void> = () => Promise.resolve(),
  ): Promise<void> {
    const { kind } = work;
    if (kind.kind === "gettingFile") {
      this.#source = kind.source;
      this.step = { kind: "choosing", source: kind.source };
      const ended = await this.#follow(work, getReady);
      this.step = IDLE;
      if (ended === "letGo") {
        this.#warn(m.backups_choose_again());
      } else if (ended !== undefined) {
        this.#arrived(ended.outcome);
      }
      return;
    }
    if (kind.kind !== "restoring" && kind.kind !== "undoing") {
      return;
    }
    if (kind.kind === "restoring") {
      this.#source = kind.source;
    }
    if (kind.previewed === null) {
      return;
    }
    const step: PreviewStep = {
      kind: "preview",
      ...kind.previewed,
      isSafetyCopy: kind.kind === "undoing",
      isRestoring: true,
    };
    this.step = step;
    const ended = await this.#follow(work, getReady);
    if (ended === undefined || ended === "letGo") {
      this.step = IDLE;
    } else {
      await this.#ended(step, ended.outcome);
    }
  }

  async #follow(
    work: BackupWork,
    getReady: () => Promise<void>,
  ): Promise<EndedWork | "letGo" | undefined> {
    const following = this.#works.follow(work);
    this.#leaveWork = following.leave;
    await getReady();
    return following.result();
  }

  #arrived(outcome: BackupWorkOutcome): void {
    if (outcome.kind === "chosenAtHome") {
      this.manner.arrivedFromHome?.(outcome.home);
      this.#show(outcome.home.chosen);
    } else if (outcome.kind === "chosen") {
      this.#show(outcome.chosen);
    } else {
      this.#failed();
    }
  }

  /** Opens the backup with its password, answering whether the backup was still wanted by then. */
  async open(password: string): Promise<boolean> {
    const step = this.step;
    if (!this.#isActive() || step.kind !== "password" || step.isOpening) {
      return false;
    }
    this.step = { ...step, isOpening: true };
    const opened = await this.restore.openSealedBackup(step.handle, password);
    if (!this.#isOpening(step.handle)) {
      return false;
    }
    if (opened.status === "error") {
      this.#letGo(step.handle);
      this.#failed();
      return true;
    }
    const answer = opened.data;
    switch (answer.kind) {
      case "preview":
        this.step = {
          kind: "preview",
          handle: answer.handle,
          isSafetyCopy: false,
          preview: answer.preview,
          isRestoring: false,
        };
        return true;
      case "wrongPassword":
      case "passwordEmpty":
        this.step = { ...step, problem: "wrong", isOpening: false };
        return true;
      case "passwordTooLong":
        this.step = { ...step, problem: "tooLong", isOpening: false };
        return true;
      case "needsMoreMemory":
        this.#letGo(step.handle);
        this.#warn(refusalWords("needsMoreMemory"));
        return true;
      case "refused":
        this.step = IDLE;
        if (
          this.manner.tellRefusalOnceOpened?.(answer.refusal, this.#source) !==
          true
        ) {
          this.#warn(refusalWords(answer.refusal));
        }
        return true;
      case "expired":
        this.step = IDLE;
        this.#warn(m.backups_choose_again());
        return true;
      default:
        assertNever(answer);
    }
  }

  #isOpening(handle: string): boolean {
    const step = this.step;
    return step.kind === "password" && step.isOpening && step.handle === handle;
  }

  forgetPasswordProblem(): void {
    if (this.step.kind === "password" && this.step.problem !== undefined) {
      this.step = { ...this.step, problem: undefined };
    }
  }

  cancel(): void {
    const step = this.step;
    if (
      step.kind === "password" ||
      (step.kind === "preview" && !step.isRestoring)
    ) {
      this.#letGo(step.handle);
    }
  }

  async confirm(): Promise<void> {
    const step = this.step;
    if (!this.#isActive() || step.kind !== "preview" || step.isRestoring) {
      return;
    }
    this.withdrawRetry();
    this.step = { ...step, isRestoring: true };
    const attending = this.#works.attend(
      step.isSafetyCopy ? "undoing" : "restoring",
    );
    this.#leaveWork = attending.leave;
    const outcome = await attending.ending(
      this.restore.restoreBackup(step.handle),
      (restored): BackupWorkOutcome =>
        restored.status === "error"
          ? { kind: "broke" }
          : { kind: "restoreEnded", outcome: restored.data },
    );
    if ((await attending.claim(isFailure(outcome))) !== "elsewhere") {
      await this.#ended(step, outcome);
    } else {
      this.step = IDLE;
    }
  }

  async #ended(step: PreviewStep, outcome: BackupWorkOutcome): Promise<void> {
    if (outcome.kind === "restoreEnded") {
      await this.#finish(step, outcome.outcome);
    } else {
      this.#letGo(step.handle);
      this.#stopped(step.isSafetyCopy ? "undoing" : "restoring", outcome);
    }
  }

  /** Claims nothing of a restore or an Undo that broke, since nothing tells whether it happened. */
  #stopped(work: "restoring" | "undoing", outcome: BackupWorkOutcome): void {
    if (outcome.kind === "notFinished") {
      this.tellNotFinished(work);
    }
  }

  /** Says that a restore or an Undo stopped before its end and changed nothing. */
  tellNotFinished(work: "restoring" | "undoing"): void {
    this.#warn(unfinishedRestoreWords(work));
  }

  /** The engine still holds a backup whose restore was refused before anything changed. */
  #refusedForNow(preview: PreviewStep): void {
    if (this.manner.keepsRefused === true) {
      this.step = { ...preview, isRestoring: false };
    } else {
      this.#letGo(preview.handle);
    }
  }

  async #finish(preview: PreviewStep, outcome: RestoreOutcome): Promise<void> {
    if (keepsBackup(outcome)) {
      this.#refusedForNow(preview);
    } else {
      this.step = IDLE;
    }
    this.tellRestored(outcome);
    if (this.#isActive()) {
      if (outcome.kind === "restored") {
        await this.onLibraryChanged(outcome.foldersToLink);
      } else if (outcome.kind === "undone") {
        await this.onLibraryChanged([]);
      }
    }
  }

  /** Says how a restore ended, with its Undo. */
  tellRestored(outcome: RestoreOutcome): void {
    switch (outcome.kind) {
      case "undone":
        this.tellUndone("undone");
        return;
      case "restored": {
        const { safetyCopy } = outcome;
        const loses = this.offersUndo() ? undoLosesWords(outcome) : undefined;
        const own = this.manner.restoredNotice?.();
        if (own !== undefined) {
          this.notices().show(own);
        } else if (safetyCopy === null) {
          this.notices().show({
            tone: "plain",
            icon: CircleCheck,
            title: m.backups_restored(),
          });
        } else {
          this.notices().offerUndo({
            title: m.backups_restored(),
            ...(loses === undefined ? {} : { body: loses }),
            undo: () => {
              void this.undo(safetyCopy);
            },
            waitsWhileHidden: true,
          });
        }
        return;
      }
      case "bookOpen":
        this.#warn(m.backups_book_open());
        return;
      case "safetyCopyNotKept":
        this.#failed(m.backups_copy_not_kept());
        return;
      case "expired":
        this.#warn(m.backups_choose_again());
        return;
      case "failed":
        this.#failed();
        return;
      default:
        assertNever(outcome);
    }
  }

  async undo(safetyCopy: SafetyCopyId): Promise<void> {
    const attending = this.#works.attend("undoing");
    const outcome = await attending.ending(
      this.restore.undoRestore(safetyCopy),
      (undone): BackupWorkOutcome =>
        undone.status === "error"
          ? { kind: "broke" }
          : { kind: "undoEnded", outcome: undone.data },
    );
    if ((await attending.claim(isFailure(outcome))) !== "elsewhere") {
      if (outcome.kind === "undoEnded") {
        this.tellUndone(outcome.outcome);
      } else {
        this.#stopped("undoing", outcome);
      }
    }
    if (this.#isActive()) {
      await this.onLibraryChanged();
    }
  }

  /** Says how undoing a restore ended. */
  tellUndone(answer: UndoOutcome): void {
    switch (answer) {
      case "undone":
        this.notices().show({
          tone: "plain",
          icon: CircleCheck,
          title: m.backups_restore_undone(),
        });
        break;
      case "bookOpen":
        this.#warn(m.backups_book_open());
        break;
      case "failed":
        this.#fail(failureNotice(m.backups_undo_failed()));
        break;
      default:
        assertNever(answer);
    }
  }

  #letGo(handle: string): void {
    this.step = IDLE;
    void this.restore.discardChosenBackup(handle);
  }

  /** Says why a file was refused, or that getting one failed. */
  tellNotChosen(refusal: Refusal | undefined): void {
    if (refusal === undefined) {
      this.#failed();
    } else {
      this.#warn(refusalWords(refusal));
    }
  }

  #warn(title: string): void {
    this.#fail(failureNotice(title, MAY_LAPSE));
  }

  #fail(failure: Notice): void {
    this.notices().show(failure);
    this.#works.toldFailure("restoring", () => {
      this.notices().withdraw(failure);
    });
  }

  #failed(title: string = m.backups_restore_failed()): void {
    const source = this.#source;
    if (!this.#isActive() || this.manner.offersRetry === false) {
      this.#fail(failureNotice(title));
      return;
    }
    this.#retry = {
      ...failureNotice(title),
      action: {
        label: m.backups_try_again(),
        run: () => {
          if (this.manner.retry === undefined) {
            void this.choose(source);
          } else {
            this.manner.retry(source);
          }
        },
      },
    };
    this.#fail(this.#retry);
  }

  /** Takes away the notice offering another try, once the person has left where it belongs. */
  withdrawRetry(): void {
    if (this.#retry !== undefined) {
      this.notices().withdraw(this.#retry);
      this.#retry = undefined;
    }
  }
}
