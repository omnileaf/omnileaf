import { CircleCheck } from "@lucide/svelte";

import { assertNever } from "#lib/assert-never.ts";
import type { commands } from "#lib/ipc/bindings.ts";
import { failureNotice, MAY_LAPSE } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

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

  constructor(
    private readonly save: SaveCopyCommand,
    private readonly notices: () => Pick<Notices, "show">,
    private readonly usesStandIns: () => boolean,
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

  async saveCopy(): Promise<void> {
    if (!this.canSave) {
      return;
    }
    this.isSaving = true;
    let saved: Awaited<ReturnType<SaveCopyCommand>>;
    try {
      saved = await this.save(this.password === "" ? null : this.password);
    } finally {
      this.isSaving = false;
    }
    if (saved.status === "error") {
      this.#fail(m.backups_copy_failed());
      return;
    }
    const answer = saved.data;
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
        if (answer.failure === "passwordTooLong") {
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
    this.notices().show({
      ...failureNotice(title, MAY_LAPSE),
      action: {
        label: m.backups_try_again(),
        run: () => {
          this.open();
        },
      },
    });
  }

  #clear(): void {
    this.password = "";
    this.confirmation = "";
    this.isTooLong = false;
  }
}
