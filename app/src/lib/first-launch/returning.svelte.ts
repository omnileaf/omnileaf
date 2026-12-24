import { CircleCheck } from "@lucide/svelte";

import {
  type RestoreCommands,
  RestoreFlow,
  type RestoreSource,
} from "#lib/backups/restore-flow.svelte.ts";
import type {
  commands,
  FolderToLink,
  RestorePreview,
} from "#lib/ipc/bindings.ts";
import type { Notices } from "#lib/notices/notices.ts";

import type { FirstLaunchStep } from "./steps.ts";

export type ReturningCommands = Omit<RestoreCommands, "chooseAtHome"> &
  Pick<
    typeof commands,
    "foldersToLink" | "homeBackupMadeOn" | "chooseHomeBackup"
  >;

/** The steps the first launch's history holds, as someone bringing their library back moves over them. */
export interface StepHistory {
  readonly step: () => FirstLaunchStep;
  readonly push: (step: FirstLaunchStep) => Promise<void>;
  readonly replace: (step: FirstLaunchStep) => Promise<void>;
  readonly back: () => Promise<void>;
}

/** Bringing a library back during the first launch: from a chosen file, or from the newest backup an earlier install left in the home folder. */
export class Returning {
  isRestored: boolean = $state(false);
  foldersToLink: readonly FolderToLink[] = $state.raw([]);
  homeBackupMadeOn: string | undefined = $state.raw();
  /** The backup Your backup shows, kept while another is being picked. */
  preview: RestorePreview | undefined = $state.raw();
  /** Where a restore under way keeps the person, whichever way Back takes the history meanwhile. */
  restoringAt: FirstLaunchStep | undefined = $state.raw();
  readonly flow: RestoreFlow;
  #source: RestoreSource["kind"] = "file";
  #homeRead = 0;
  #foldersRead = 0;

  constructor(
    private readonly restoring: ReturningCommands,
    notices: () => Pick<Notices, "show" | "withdraw">,
    private readonly history: StepHistory,
    isRestored: boolean,
  ) {
    this.isRestored = isRestored;
    this.flow = new RestoreFlow(
      { ...restoring, chooseAtHome: () => this.#chooseAtHome() },
      () => ({
        show: (notice) => {
          notices().show(notice);
        },
        withdraw: (notice) => {
          notices().withdraw(notice);
        },
        offerUndo: ({ title }) => {
          notices().show({ tone: "plain", icon: CircleCheck, title });
        },
      }),
      (folders) => this.#restored(folders ?? []),
      () => false,
      (source) => {
        void (source.kind === "home"
          ? this.restoreNewest()
          : this.chooseFile());
      },
    );
  }

  get isChoosing(): boolean {
    return this.flow.step.kind === "choosing";
  }

  /** From the tap on Restore the newest until it ends, apart from while its password is asked for. */
  get isRestoringNewest(): boolean {
    return (
      this.#source === "home" &&
      (this.isChoosing || this.flow.step.kind === "preview")
    );
  }

  async lookInHome(): Promise<void> {
    const read = ++this.#homeRead;
    this.homeBackupMadeOn = undefined;
    const found = await this.restoring.homeBackupMadeOn();
    if (read === this.#homeRead && found.status === "ok") {
      this.homeBackupMadeOn = found.data ?? undefined;
    }
  }

  async readFolders(): Promise<void> {
    const read = ++this.#foldersRead;
    const folders = await this.restoring.foldersToLink();
    if (read === this.#foldersRead && folders.status === "ok") {
      this.foldersToLink = folders.data.folders;
    }
  }

  async chooseFile(): Promise<void> {
    this.#source = "file";
    await this.#settleAfter(this.flow.choose({ kind: "file" }));
  }

  async restoreNewest(): Promise<void> {
    this.#source = "home";
    await this.#settleAfter(this.flow.choose({ kind: "home" }));
  }

  async open(password: string): Promise<void> {
    await this.#settleAfter(this.flow.open(password));
  }

  async cancelPassword(): Promise<void> {
    this.flow.cancel();
    await this.#settle();
  }

  async restore(): Promise<void> {
    if (this.restoringAt !== undefined) {
      return;
    }
    this.restoringAt = this.history.step();
    try {
      await this.flow.confirm();
    } finally {
      this.restoringAt = undefined;
    }
    await this.#settle();
  }

  /** Lets go of the previewed backup once Back has left it. */
  leftPreview(): void {
    if (this.restoringAt === undefined) {
      this.preview = undefined;
      this.flow.cancel();
    }
  }

  dispose(): void {
    this.flow.dispose();
  }

  async #chooseAtHome(): ReturnType<(typeof commands)["chooseBackup"]> {
    const answer = await this.restoring.chooseHomeBackup();
    return answer.status === "error"
      ? answer
      : { status: "ok", data: answer.data.chosen };
  }

  /** Lets go of a backup read only once the person had left the step that asked for it. */
  async #settleAfter(asked: Promise<void>): Promise<void> {
    const from = this.history.step();
    await asked;
    if (this.history.step() === from) {
      await this.#settle();
    } else {
      this.flow.cancel();
      this.preview = undefined;
    }
  }

  /** Shows where the flow got to: a chosen file's preview on its own step, the home folder's newest restored at once, and Welcome back when nothing is held any more. */
  async #settle(): Promise<void> {
    const { step } = this.flow;
    const isOnPreview = this.history.step() === "your-backup";
    if (step.kind === "preview" && this.#source === "home") {
      await this.restore();
    } else if (step.kind === "preview") {
      this.preview = step.preview;
      if (!isOnPreview) {
        await this.history.push("your-backup");
      }
    } else if (step.kind === "idle" && this.preview !== undefined) {
      this.preview = undefined;
      if (isOnPreview) {
        await this.history.back();
      }
    }
  }

  async #restored(folders: FolderToLink[]): Promise<void> {
    ++this.#foldersRead;
    this.isRestored = true;
    this.foldersToLink = folders;
    if (this.#source === "home") {
      await this.history.push("link");
    } else if (this.history.step() === "your-backup") {
      await this.history.replace("home");
    } else {
      await this.history.push("home");
    }
  }
}
