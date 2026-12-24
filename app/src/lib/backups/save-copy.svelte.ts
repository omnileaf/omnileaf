import { CircleCheck } from "@lucide/svelte";

import { assertNever } from "#lib/assert-never.ts";
import type {
  BackupWorkOutcome,
  commands,
  SavedCopy,
} from "#lib/ipc/bindings.ts";
import { failureNotice, MAY_LAPSE } from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import {
  type EndedWork,
  type PageBackupWork,
  UNFOLLOWED_WORK,
} from "./backup-work.svelte.ts";
import { copyFailureWords, savedPlace, savedWords } from "./backup-words.ts";

const ONLY_WHITE_SPACE = /^\p{White_Space}+$/u;

export type SaveCopyCommand = (typeof commands)["saveBackupCopy"];

/** The Save a copy sheet: an optional password typed twice, then Android's Save picker. */
export class SaveCopy {
  isOpen = $state(false);
  password = $state("");
  confirmation = $state("");
  isSaving = $state(false);
  isTooLong = $state(false);
  #active = true;
  #retry: Notice | undefined;
  #leaveWork: (() => void) | undefined;

  constructor(
    private readonly save: SaveCopyCommand,
    private readonly notices: () => Pick<Notices, "show" | "withdraw">,
    private readonly usesStandIns: () => boolean,
    private readonly works: PageBackupWork = UNFOLLOWED_WORK,
  ) {}

  get asksToConfirm(): boolean {
    return this.password !== "";
  }

  /** The two fields disagree once the second is no longer the start of the first. */
  get isMismatched(): boolean {
    return (
      this.confirmation !== "" && !this.password.startsWith(this.confirmation)
    );
  }

  /** A password of only white space, which the command counts as empty. */
  get isOnlySpaces(): boolean {
    return this.password !== "" && ONLY_WHITE_SPACE.test(this.password);
  }

  get canSave(): boolean {
    return (
      !this.isSaving &&
      !this.isTooLong &&
      !this.isOnlySpaces &&
      (this.password === "" || this.password === this.confirmation)
    );
  }

  open(): void {
    if (!this.#isActive()) {
      return;
    }
    this.#withdrawRetry();
    this.#clear();
    this.isOpen = true;
  }

  close(): void {
    if (this.isSaving) {
      return;
    }
    this.isOpen = false;
    this.#clear();
  }

  type(password: string): void {
    this.password = password;
    this.isTooLong = false;
    if (password === "") {
      this.confirmation = "";
    }
  }

  #isActive(): boolean {
    return this.#active;
  }

  dispose(): void {
    this.#active = false;
    this.#leaveWork?.();
    this.isOpen = false;
    this.#clear();
    this.#withdrawRetry();
  }

  async saveCopy(): Promise<void> {
    if (!this.#isActive() || !this.canSave) {
      return;
    }
    this.isSaving = true;
    const attending = this.works.attend("savingCopy");
    this.#leaveWork = attending.leave;
    let answer: SavedCopy | undefined;
    let isOwn: boolean;
    try {
      const outcome = await attending.ending(
        this.save(this.password === "" ? null : this.password),
        (saved): BackupWorkOutcome =>
          saved.status === "error"
            ? { kind: "broke" }
            : { kind: "copySaved", outcome: saved.data },
      );
      answer = outcome.kind === "copySaved" ? outcome.outcome : undefined;
      isOwn = (await attending.claim(answer?.kind !== "saved")) !== "elsewhere";
    } finally {
      this.isSaving = false;
    }
    if (isOwn) {
      this.tell(answer);
    }
  }

  /** Shows a copy still being saved since before the page was opened as the sheet shows its own. */
  async resume(): Promise<void> {
    const running = this.works.unattended("savingCopy");
    if (running === undefined || !this.#isActive() || this.isSaving) {
      return;
    }
    const following = this.works.follow(running);
    this.#leaveWork = following.leave;
    this.open();
    this.isSaving = true;
    let ended: EndedWork | "letGo" | undefined;
    try {
      ended = await following.result();
    } finally {
      this.isSaving = false;
    }
    if (ended !== undefined && ended !== "letGo") {
      this.tell(
        ended.outcome.kind === "copySaved" ? ended.outcome.outcome : undefined,
      );
    }
  }

  /** Says how saving the copy ended, nothing answered being an error of the app's own. */
  tell(answer: SavedCopy | undefined): void {
    if (answer === undefined) {
      this.#fail(m.backups_copy_failed());
      return;
    }
    switch (answer.kind) {
      case "cancelled":
        return;
      case "saved":
        this.close();
        this.notices().show({
          tone: "plain",
          icon: CircleCheck,
          title: savedWords(
            savedPlace(answer.provider, answer.folder, this.usesStandIns()),
          ),
        });
        return;
      case "failed":
        if (answer.failure === "passwordTooLong" && this.isOpen) {
          this.isTooLong = true;
          return;
        }
        this.#fail(copyFailureWords(answer.failure));
        return;
      default:
        assertNever(answer);
    }
  }

  #fail(title: string): void {
    this.close();
    const failure: Notice = this.#isActive()
      ? {
          ...failureNotice(title, MAY_LAPSE),
          action: {
            label: m.backups_try_again(),
            run: () => {
              this.open();
            },
          },
        }
      : failureNotice(title, MAY_LAPSE);
    if (this.#isActive()) {
      this.#retry = failure;
    }
    this.notices().show(failure);
    this.works.toldFailure("savingCopy", () => {
      this.notices().withdraw(failure);
    });
  }

  #withdrawRetry(): void {
    if (this.#retry !== undefined) {
      this.notices().withdraw(this.#retry);
      this.#retry = undefined;
    }
  }

  #clear(): void {
    this.password = "";
    this.confirmation = "";
    this.isTooLong = false;
  }
}
