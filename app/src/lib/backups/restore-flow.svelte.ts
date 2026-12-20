import { CircleCheck } from "@lucide/svelte";

import { assertNever } from "#lib/assert-never.ts";
import type {
  ChosenBackup,
  commands,
  RecentId,
  RestoreOutcome,
  RestorePreview,
} from "#lib/ipc/bindings.ts";
import { failureNotice, MAY_LAPSE } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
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
>;

export type RestoreSource =
  | { readonly kind: "file" }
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
    };

const IDLE: RestoreStep = { kind: "idle" };

/** Choosing a backup, its password, the one confirmation, the restore and its Undo. */
export class RestoreFlow {
  step: RestoreStep = $state.raw(IDLE);
  #source: RestoreSource = { kind: "file" };

  constructor(
    private readonly restore: RestoreCommands,
    private readonly notices: () => Pick<Notices, "show" | "offerUndo">,
    private readonly onLibraryChanged: () => Promise<void>,
    private readonly offersUndo: () => boolean,
  ) {}

  get isBusy(): boolean {
    return this.step.kind !== "idle";
  }

  async choose(source: RestoreSource): Promise<void> {
    if (this.step.kind !== "idle") {
      return;
    }
    this.#source = source;
    this.step = { kind: "choosing" };
    const chosen =
      source.kind === "file"
        ? await this.restore.chooseBackup()
        : await this.restore.chooseRecentBackup(source.id);
    if (chosen.status === "error") {
      this.step = IDLE;
      this.#failed();
      return;
    }
    this.#follow(chosen.data);
  }

  #follow(chosen: ChosenBackup): void {
    switch (chosen.kind) {
      case "cancelled":
        this.step = IDLE;
        return;
      case "refused":
        this.step = IDLE;
        this.#warn(refusalWords(chosen.refusal));
        return;
      case "needsPassword":
        this.step = {
          kind: "password",
          handle: chosen.handle,
          problem: undefined,
          isOpening: false,
        };
        return;
      case "preview":
        this.step = {
          kind: "preview",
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
    if (step.kind !== "password" || step.isOpening) {
      return;
    }
    this.step = { ...step, isOpening: true };
    const opened = await this.restore.openSealedBackup(step.handle, password);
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
    if (step.kind !== "preview" || step.isRestoring) {
      return;
    }
    this.step = { ...step, isRestoring: true };
    const restored = await this.restore.restoreBackup(step.handle);
    if (restored.status === "error") {
      this.#letGo(step.handle);
      this.#failed();
      return;
    }
    await this.#finish(step.handle, restored.data);
  }

  async #finish(handle: string, outcome: RestoreOutcome): Promise<void> {
    switch (outcome.kind) {
      case "restored": {
        this.step = IDLE;
        const { safetyCopy, historyLeftOut } = outcome;
        this.notices().offerUndo({
          title: m.backups_restored(),
          ...(historyLeftOut === null || !this.offersUndo()
            ? {}
            : { body: undoLosesWords(historyLeftOut) }),
          undo: () => {
            void this.undo(safetyCopy);
          },
        });
        await this.onLibraryChanged();
        return;
      }
      case "bookOpen":
        this.#letGo(handle);
        this.#warn(m.backups_book_open());
        return;
      case "safetyCopyNotKept":
        this.#letGo(handle);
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

  async undo(safetyCopy: RecentId): Promise<void> {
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
    await this.onLibraryChanged();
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
    this.notices().show({
      ...failureNotice(title),
      action: {
        label: m.backups_try_again(),
        run: () => {
          void this.choose(source);
        },
      },
    });
  }
}
