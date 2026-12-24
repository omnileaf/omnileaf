import { createContext } from "svelte";

import { reportFailure } from "#lib/errors/report-failure.ts";
import type { commands } from "#lib/ipc/bindings.ts";
import { noticeFailure, noticeFailureOf } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

export type RescanEveryFolder = () => ReturnType<
  typeof commands.rescanLibraryFolders
>;

type RescannedEveryFolder = Awaited<ReturnType<RescanEveryFolder>>;

export type ServedRescan = RescannedEveryFolder | { readonly status: "thrown" };

export type FailureNotice = "shown" | "quiet";

interface Asker {
  readonly failureNotice: FailureNotice;
  readonly serve: (served: ServedRescan) => void;
}

export class CoalescedRescan {
  readonly #rescan: RescanEveryFolder;
  readonly #notices: Pick<Notices, "show">;
  #askers: Asker[] = [];
  #isRunning = false;
  readonly #listeners = new Set<() => void>();

  constructor(rescan: RescanEveryFolder, notices: Pick<Notices, "show">) {
    this.#rescan = rescan;
    this.#notices = notices;
  }

  request(failureNotice: FailureNotice): Promise<ServedRescan> {
    const served = new Promise<ServedRescan>((serve) => {
      this.#askers.push({ failureNotice, serve });
    });
    if (!this.#isRunning) {
      this.#isRunning = true;
      void this.#runWhileAsked();
    }
    return served;
  }

  /** An unreachable folder can stay unreachable for another cause, which changes no library and so is told here alone. */
  onRescanned(heard: () => void): () => void {
    this.#listeners.add(heard);
    return () => {
      this.#listeners.delete(heard);
    };
  }

  async #runWhileAsked(): Promise<void> {
    try {
      while (this.#askers.length > 0) {
        const askers = this.#askers;
        this.#askers = [];
        const served = await this.#rescanOnce(
          askers.some(({ failureNotice }) => failureNotice === "shown"),
        );
        for (const { serve } of askers) {
          serve(served);
        }
        for (const heard of this.#listeners) {
          heard();
        }
      }
    } finally {
      this.#isRunning = false;
    }
  }

  async #rescanOnce(showsFailure: boolean): Promise<ServedRescan> {
    try {
      const rescanned = await this.#rescan();
      if (showsFailure) {
        this.#noticeIfFailed(rescanned);
      }
      return rescanned;
    } catch (error) {
      reportFailure(error);
      return { status: "thrown" };
    }
  }

  #noticeIfFailed(rescanned: RescannedEveryFolder): void {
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
  }
}

export const [getEveryFolderRescan, setEveryFolderRescan] =
  createContext<CoalescedRescan>();
