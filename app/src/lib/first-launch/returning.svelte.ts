import { CircleCheck } from "@lucide/svelte";

import {
  type PageBackupWork,
  UNFOLLOWED_WORK,
} from "#lib/backups/backup-work.svelte.ts";
import { refusalWords } from "#lib/backups/backup-words.ts";
import {
  type RestoreCommands,
  restoredOlderNotice,
  RestoreFlow,
  type RestoreSource,
} from "#lib/backups/restore-flow.svelte.ts";
import type {
  commands,
  FolderToLink,
  HomeBackupChosen,
  Refusal,
  RestorePreview,
} from "#lib/ipc/bindings.ts";
import { failureNotice, MAY_LAPSE } from "#lib/notices/notice-failure.ts";
import type { Notice, Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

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
  /** Goes back to the welcome and on from there over these steps alone. */
  readonly restart: (steps: readonly FirstLaunchStep[]) => Promise<void>;
  readonly back: () => Promise<void>;
}

/** Bringing a library back during the first launch: from a chosen file, or from the newest backup an earlier install left in the home folder. */
export class Returning {
  isRestored: boolean = $state(false);
  foldersToLink: readonly FolderToLink[] = $state.raw([]);
  homeBackupMadeOn: string | undefined = $state.raw();
  /** The backup Your backup shows, kept while another is being picked. */
  preview: RestorePreview | undefined = $state.raw();
  /** Where a restore under way, or the newest at home being read for one, keeps the person, whichever way Back takes the history meanwhile. */
  restoringAt: FirstLaunchStep | undefined = $state.raw();
  /** The home folder is being looked in, so what is known of it may be about an earlier one. */
  isLooking: boolean = $state(false);
  readonly flow: RestoreFlow;
  #source: RestoreSource["kind"] = $state.raw("file");
  #chosenFrom: FirstLaunchStep = "welcome-back";
  /** What offers a file while no backup at home can be read, kept while a choice begun from it runs. */
  #fileOffer: Notice | undefined;
  #isFileOffered = false;
  /** The day of the backup at home being restored when newer ones there could not be read. */
  #olderDay: string | undefined;
  /** The backup at home chosen last. */
  #homeFile: string | undefined;
  /** The backups in this home folder whose password showed them damaged, which are not offered again. */
  #damagedAtHome: readonly string[] = [];
  /** Says that the backup at home just opened is damaged, until what comes of the ones left says so too. */
  #damagedNotice: Notice | undefined;
  #homeRead = 0;
  #foldersRead = 0;

  constructor(
    private readonly restoring: ReturningCommands,
    private readonly notices: () => Pick<Notices, "show" | "withdraw">,
    private readonly history: StepHistory,
    isRestored: boolean,
    works: PageBackupWork = UNFOLLOWED_WORK,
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
      {
        retry: (source) => {
          void this.#tryAgain(source);
        },
        tellRefusal: (refusal, { kind }) =>
          kind === "home" && this.#offerFile(refusal),
        tellRefusalOnceOpened: (refusal, { kind }) =>
          kind === "home" && this.#refusedOnceOpened(refusal),
        restoredNotice: () =>
          this.#source === "home" && this.#olderDay !== undefined
            ? restoredOlderNotice(this.#olderDay)
            : undefined,
        keepsRefused: true,
        arrivedFromHome: (home) => {
          this.#noteHome(home);
        },
        works,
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
      (this.isChoosing || this.restoringAt !== undefined)
    );
  }

  /** What restoring the newest is at whether or not the list of work tells of it, or nothing once its backup turned out not to open as it is. */
  get newestStage(): "checking" | "restoring" | undefined {
    if (this.isChoosing) {
      return "checking";
    }
    return this.flow.step.kind === "preview" || this.isRestored
      ? "restoring"
      : undefined;
  }

  get isReadingFile(): boolean {
    return this.#source === "file" && this.isChoosing;
  }

  async lookInHome(): Promise<void> {
    const read = ++this.#homeRead;
    this.#letGoOfEarlierTry();
    this.#damagedAtHome = [];
    this.isLooking = true;
    try {
      const found = await this.restoring.homeBackupMadeOn();
      if (read === this.#homeRead) {
        this.homeBackupMadeOn =
          found.status === "ok" ? (found.data ?? undefined) : undefined;
      }
    } finally {
      if (read === this.#homeRead) {
        this.isLooking = false;
      }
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
    if (!this.flow.canChoose) {
      return;
    }
    this.#hideFileOffer();
    this.#source = "file";
    const from = this.history.step();
    if (from !== "your-backup") {
      this.#chosenFrom = from;
    }
    await this.#settleAfter(this.flow.choose({ kind: "file" }));
  }

  async restoreNewest(): Promise<void> {
    if (!this.flow.canChoose) {
      return;
    }
    this.#letGoOfEarlierTry();
    await this.#readNewest(this.history.step(), () =>
      this.flow.choose({ kind: "home" }),
    );
  }

  async #readNewest(
    at: FirstLaunchStep,
    choosing: () => Promise<void>,
  ): Promise<void> {
    this.#source = "home";
    this.restoringAt = at;
    try {
      await choosing();
      if (this.history.step() !== at) {
        await this.history.push(at);
      }
    } finally {
      this.restoringAt = undefined;
    }
    await this.#settle();
  }

  /** Goes on with a restore, or a backup being read for one, that was under way as the page was loaded again. */
  async resume(): Promise<void> {
    const work = this.flow.toResume;
    if (work === undefined || this.restoringAt !== undefined) {
      return;
    }
    const { kind } = work;
    const resumingAt = (...steps: FirstLaunchStep[]): Promise<void> =>
      this.flow.resume(work, () => this.#goThrough(steps));
    if (kind.kind === "gettingFile") {
      if (kind.source.kind === "home") {
        await this.#readNewest("home", () => resumingAt("home"));
      } else {
        this.#source = "file";
        await this.#settleAfter(resumingAt("welcome-back"), "welcome-back");
      }
    } else if (kind.kind === "restoring" && kind.previewed !== null) {
      this.#source = kind.source.kind;
      if (kind.source.kind === "home") {
        this.#olderDay = kind.source.olderDay ?? undefined;
        await this.#restoreAt("home", () => resumingAt("home"));
      } else {
        this.preview = kind.previewed.preview;
        await this.#restoreAt("your-backup", () =>
          resumingAt("welcome-back", "your-backup"),
        );
      }
    }
  }

  /** Puts the steps that lead to where the person was back into a history a page load emptied. */
  async #goThrough(steps: readonly FirstLaunchStep[]): Promise<void> {
    if (this.history.step() === steps.at(-1)) {
      return;
    }
    for (const step of steps) {
      await this.history.push(step);
    }
  }

  /** Goes on to the home folder step once the library was restored with this page none the wiser. */
  async goOnIfRestored(): Promise<void> {
    if (this.isRestored) {
      return;
    }
    const folders = await this.restoring.foldersToLink();
    if (
      folders.status === "ok" &&
      folders.data.restored &&
      !this.#isRestoredNow()
    ) {
      await this.#restored(folders.data.folders);
    }
  }

  #isRestoredNow(): boolean {
    return this.isRestored;
  }

  /** Opens the backup with its password, and asks for the next one at home when that shows it damaged. */
  async open(password: string): Promise<void> {
    const at = this.history.step();
    const damagedBefore = this.#damagedAtHome.length;
    if (!(await this.flow.open(password))) {
      return;
    }
    await this.#settleAfter(Promise.resolve(), at);
    if (
      this.#damagedAtHome.length > damagedBefore &&
      this.history.step() === at &&
      this.flow.canChoose
    ) {
      await this.#readNewest(at, () => this.flow.choose({ kind: "home" }));
    }
  }

  async cancelPassword(): Promise<void> {
    this.flow.cancel();
    await this.#showWhatIsHeld();
  }

  async restore(): Promise<void> {
    if (this.restoringAt !== undefined) {
      return;
    }
    await this.#restoreAt(this.history.step(), () => this.flow.confirm());
  }

  async #restoreAt(
    at: FirstLaunchStep,
    restoring: () => Promise<void>,
  ): Promise<void> {
    this.restoringAt = at;
    try {
      await restoring();
    } finally {
      this.restoringAt = undefined;
    }
    const now = this.history.step();
    if (!this.isRestored && now !== at) {
      this.moved(at, now);
    }
    await this.#showWhatIsHeld();
  }

  /** Lets go of what belongs to a step the person has left: the backup it previewed and any notice offering another try there. */
  moved(from: FirstLaunchStep, to: FirstLaunchStep): void {
    if (this.restoringAt !== undefined) {
      return;
    }
    const isHeld = this.flow.step.kind === "preview";
    const leftHeldBackup =
      isHeld &&
      (this.#source === "home" ? to !== "home" : from === "your-backup");
    if (leftHeldBackup) {
      this.flow.cancel();
    }
    if (from === "your-backup") {
      this.preview = undefined;
    }
    const isWhereItBelongs =
      this.#source === "home"
        ? to === "home"
        : to === "your-backup" || to === this.#chosenFrom;
    if (leftHeldBackup || !isWhereItBelongs) {
      this.flow.withdrawRetry();
    }
    if (to !== "home" && to !== "your-backup") {
      this.#dropFileOffer();
    }
  }

  dispose(): void {
    this.#dropFileOffer();
    this.flow.dispose();
  }

  async #chooseAtHome(): ReturnType<(typeof commands)["chooseBackup"]> {
    const answer = await this.restoring.chooseHomeBackup([
      ...this.#damagedAtHome,
    ]);
    if (answer.status === "error") {
      return answer;
    }
    this.#noteHome(answer.data);
    return { status: "ok", data: answer.data.chosen };
  }

  #noteHome({ file, chosen, madeOn, skippedNewer }: HomeBackupChosen): void {
    this.#homeFile = file ?? undefined;
    this.#olderDay = skippedNewer ? (madeOn ?? undefined) : undefined;
    if (chosen.kind !== "refused" && madeOn !== null) {
      this.homeBackupMadeOn = madeOn;
    }
  }

  /** Restores a backup still held, or asks for one again the way it was asked for. */
  #tryAgain({ kind }: RestoreSource): Promise<void> {
    if (this.flow.step.kind === "preview") {
      return this.restore();
    }
    return kind === "home" ? this.restoreNewest() : this.chooseFile();
  }

  /** Passes over a backup at home its password shows damaged, stops offering any for one from a newer app as before a password, and leaves any other failure to the usual words. */
  #refusedOnceOpened(refusal: Refusal): boolean {
    if (refusal === "fromNewerApp") {
      return this.#offerFile(refusal);
    }
    if (refusal !== "damaged" || this.#homeFile === undefined) {
      return false;
    }
    this.#damagedAtHome = [...this.#damagedAtHome, this.#homeFile];
    this.#withdrawDamaged();
    this.#damagedNotice = failureNotice(refusalWords(refusal), MAY_LAPSE);
    this.notices().show(this.#damagedNotice);
    return true;
  }

  #withdrawDamaged(): void {
    if (this.#damagedNotice !== undefined) {
      this.notices().withdraw(this.#damagedNotice);
      this.#damagedNotice = undefined;
    }
  }

  /** None of the newest backups at home opened, so the step stops offering them and a file can be chosen instead. */
  #offerFile(refusal: Refusal): boolean {
    this.homeBackupMadeOn = undefined;
    if (refusal !== "fromNewerApp") {
      this.#withdrawDamaged();
    }
    this.#fileOffer = {
      ...failureNotice(
        refusal === "fromNewerApp"
          ? refusalWords(refusal)
          : m.first_launch_backups_unreadable(),
      ),
      action: {
        label: m.first_launch_choose_file(),
        run: () => {
          void this.chooseFile();
        },
      },
    };
    return true;
  }

  #showFileOffer(): void {
    if (
      this.#fileOffer !== undefined &&
      !this.#isFileOffered &&
      this.history.step() === "home"
    ) {
      this.#isFileOffered = true;
      this.notices().show(this.#fileOffer);
    }
  }

  #hideFileOffer(): void {
    if (this.#fileOffer !== undefined && this.#isFileOffered) {
      this.#isFileOffered = false;
      this.notices().withdraw(this.#fileOffer);
    }
  }

  #dropFileOffer(): void {
    this.#hideFileOffer();
    this.#fileOffer = undefined;
  }

  /** Lets go of a backup at home still held, and of the notices about an earlier try or an earlier home folder. */
  #letGoOfEarlierTry(): void {
    if (this.#source === "home") {
      this.flow.cancel();
    }
    this.flow.withdrawRetry();
    this.#withdrawDamaged();
    this.#dropFileOffer();
  }

  /** Lets go of a backup read only once the person had left the step that asked for it. */
  async #settleAfter(
    asked: Promise<void>,
    from: FirstLaunchStep = this.history.step(),
  ): Promise<void> {
    await asked;
    if (this.history.step() === from) {
      await this.#settle();
    } else {
      this.flow.cancel();
      this.preview = undefined;
    }
  }

  /** Shows where the flow got to: a chosen file's preview on its own step, and the home folder's newest restored at once. */
  async #settle(): Promise<void> {
    const { step } = this.flow;
    if (step.kind !== "preview") {
      await this.#showWhatIsHeld();
    } else if (this.#source === "home") {
      await this.restore();
    } else {
      this.#dropFileOffer();
      this.preview = step.preview;
      if (this.history.step() !== "your-backup") {
        await this.history.push("your-backup");
      }
    }
  }

  /** Leaves Your backup for the step the file was chosen from once no backup is held any more, where a file is offered again if nothing else is. */
  async #showWhatIsHeld(): Promise<void> {
    if (this.flow.step.kind !== "idle") {
      return;
    }
    if (this.preview !== undefined) {
      if (this.history.step() === "your-backup") {
        await this.history.back();
      }
      this.preview = undefined;
    }
    this.#showFileOffer();
  }

  /** Nothing leads back to choosing a backup once one is restored, so only the steps still ahead stay in history. */
  async #restored(folders: FolderToLink[]): Promise<void> {
    ++this.#foldersRead;
    this.isRestored = true;
    this.foldersToLink = folders;
    this.#letGoOfEarlierTry();
    await this.history.restart(
      this.#source === "home" ? ["home", "link"] : ["home"],
    );
  }
}
