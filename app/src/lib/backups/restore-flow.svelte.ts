import { CircleCheck } from "@lucide/svelte";

import { assertNever } from "#lib/assert-never.ts";
import type {
  ChosenBackup,
  commands,
  FolderToLink,
  RecentId,
  Refusal,
  RestoreOutcome,
  RestorePreview,
  SafetyCopyId,
} from "#lib/ipc/bindings.ts";
import { failureNotice, MAY_LAPSE } from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import { refusalWords, undoLosesWords } from "./backup-words.ts";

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
  | { readonly kind: "choosing" }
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

/** What a page changes about the flow, each left out as Settings has it. */
export interface RestoreManner {
  /** Runs instead of choosing again when a failure's notice offers another try. */
  readonly retry?: (source: RestoreSource) => void;
  /** Tells why a file was refused in the page's own way, answering false to leave it to the usual words. */
  readonly tellRefusal?: (refusal: Refusal, source: RestoreSource) => boolean;
  /** Says that the library was restored in the page's own way, answering nothing to leave it to the usual words. */
  readonly restoredNotice?: () => Notice | undefined;
  /** Keeps a backup whose restore was refused for now previewed, so it can be restored again. */
  readonly keepsRefused?: boolean;
}

/** Choosing a backup, its password, the one confirmation, the restore and its Undo. */
export class RestoreFlow {
  step: RestoreStep = $state.raw(IDLE);
  #active = true;
  #retry: Notice | undefined;
  #source: RestoreSource = { kind: "file" };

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
    this.withdrawRetry();
    const step = this.step;
    if (
      (step.kind === "password" && !step.isOpening) ||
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
    this.step = { kind: "choosing" };
    const chosen = await this.#chooseFrom(source);
    const wasLeft = chosen.status === "ok" && chosen.data.kind === "cancelled";
    if (before.kind === "preview" && !(wasLeft && this.#isActive())) {
      void this.restore.discardChosenBackup(before.handle);
    }
    if (!this.#isActive()) {
      if (
        chosen.status === "ok" &&
        (chosen.data.kind === "preview" ||
          chosen.data.kind === "needsPassword" ||
          chosen.data.kind === "safetyCopy")
      ) {
        this.#letGo(chosen.data.handle);
      }
      return;
    }
    if (chosen.status === "error") {
      this.step = IDLE;
      this.#failed();
      return;
    }
    if (chosen.data.kind === "cancelled") {
      this.step = before;
      return;
    }
    this.#follow(chosen.data);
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

  #follow(chosen: Exclude<ChosenBackup, { kind: "cancelled" }>): void {
    switch (chosen.kind) {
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

  async open(password: string): Promise<void> {
    const step = this.step;
    if (!this.#isActive() || step.kind !== "password" || step.isOpening) {
      return;
    }
    this.step = { ...step, isOpening: true };
    const opened = await this.restore.openSealedBackup(step.handle, password);
    if (!this.#isActive()) {
      this.#letGo(
        opened.status === "ok" && opened.data.kind === "preview"
          ? opened.data.handle
          : step.handle,
      );
      return;
    }
    if (opened.status === "error") {
      this.#letGo(step.handle);
      this.#failed();
      return;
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
        return;
      case "wrongPassword":
      case "passwordEmpty":
        this.step = { ...step, problem: "wrong", isOpening: false };
        return;
      case "passwordTooLong":
        this.step = { ...step, problem: "tooLong", isOpening: false };
        return;
      case "needsMoreMemory":
        this.#letGo(step.handle);
        this.#warn(refusalWords("needsMoreMemory"));
        return;
      case "damaged":
        this.step = IDLE;
        this.#warn(refusalWords("damaged"));
        return;
      case "expired":
        this.step = IDLE;
        this.#warn(m.backups_choose_again());
        return;
      default:
        assertNever(answer);
    }
  }

  forgetPasswordProblem(): void {
    if (this.step.kind === "password" && this.step.problem !== undefined) {
      this.step = { ...this.step, problem: undefined };
    }
  }

  cancel(): void {
    const step = this.step;
    if (step.kind === "password" && !step.isOpening) {
      this.#letGo(step.handle);
    } else if (step.kind === "preview" && !step.isRestoring) {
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
    const restored = await this.restore.restoreBackup(step.handle);
    if (!this.#isActive()) {
      this.#letGo(step.handle);
      return;
    }
    if (restored.status === "error") {
      this.#refusedForNow(step);
      this.#failed();
      return;
    }
    await this.#finish(step, restored.data);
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
    switch (outcome.kind) {
      case "undone":
        this.step = IDLE;
        this.notices().show({
          tone: "plain",
          icon: CircleCheck,
          title: m.backups_restore_undone(),
        });
        await this.onLibraryChanged([]);
        return;
      case "restored": {
        this.step = IDLE;
        const { safetyCopy, historyLeftOut } = outcome;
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
            ...(historyLeftOut === null || !this.offersUndo()
              ? {}
              : { body: undoLosesWords(historyLeftOut) }),
            undo: () => {
              void this.undo(safetyCopy);
            },
          });
        }
        await this.onLibraryChanged(outcome.foldersToLink);
        return;
      }
      case "bookOpen":
        this.#refusedForNow(preview);
        this.#warn(m.backups_book_open());
        return;
      case "safetyCopyNotKept":
        this.#refusedForNow(preview);
        this.#failed(m.backups_copy_not_kept());
        return;
      case "expired":
        this.step = IDLE;
        this.#warn(m.backups_choose_again());
        return;
      case "failed":
        this.step = IDLE;
        this.#failed();
        return;
      default:
        assertNever(outcome);
    }
  }

  async undo(safetyCopy: SafetyCopyId): Promise<void> {
    const undone = await this.restore.undoRestore(safetyCopy);
    const answer = undone.status === "ok" ? undone.data : "failed";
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
        this.notices().show(failureNotice(m.backups_undo_failed()));
        break;
      default:
        assertNever(answer);
    }
    if (this.#isActive()) {
      await this.onLibraryChanged();
    }
  }

  #letGo(handle: string): void {
    this.step = IDLE;
    void this.restore.discardChosenBackup(handle);
  }

  #warn(title: string): void {
    this.notices().show(failureNotice(title, MAY_LAPSE));
  }

  #failed(title: string = m.backups_restore_failed()): void {
    const source = this.#source;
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
    this.notices().show(this.#retry);
  }

  /** Takes away the notice offering another try, once the person has left where it belongs. */
  withdrawRetry(): void {
    if (this.#retry !== undefined) {
      this.notices().withdraw(this.#retry);
      this.#retry = undefined;
    }
  }
}
