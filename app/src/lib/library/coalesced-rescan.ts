import { reportFailure } from "#lib/errors/report-failure.ts";
import type { commands } from "#lib/ipc/bindings.ts";
import { noticeFailure, noticeFailureOf } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

export type RescanEveryFolder = () => ReturnType<
  typeof commands.rescanLibraryFolders
>;

export class CoalescedRescan {
  readonly #rescan: RescanEveryFolder;
  readonly #notices: Pick<Notices, "show">;
  #isRunning = false;
  #runsAgain = false;

  constructor(rescan: RescanEveryFolder, notices: Pick<Notices, "show">) {
    this.#rescan = rescan;
    this.#notices = notices;
  }

  request(): void {
    if (this.#isRunning) {
      this.#runsAgain = true;
      return;
    }
    this.#isRunning = true;
    void this.#runUntilAsked();
  }

  async #runUntilAsked(): Promise<void> {
    try {
      do {
        this.#runsAgain = false;
        await this.#rescanOnce();
      } while (this.#isAskedAgain());
    } finally {
      this.#isRunning = false;
    }
  }

  #isAskedAgain(): boolean {
    return this.#runsAgain;
  }

  async #rescanOnce(): Promise<void> {
    try {
      const rescanned = await this.#rescan();
      if (rescanned.status === "error") {
        noticeFailureOf(
          this.#notices,
          rescanned.error,
          m.library_rescan_all_failed(),
        );
      } else if (
        rescanned.data.length > 0 &&
        rescanned.data.every(({ outcome }) => outcome.kind === "unreachable")
      ) {
        noticeFailure(this.#notices, m.library_rescan_all_failed());
      }
    } catch (error) {
      reportFailure(error);
    }
  }
}
