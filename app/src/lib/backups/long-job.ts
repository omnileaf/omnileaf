import type { BackupWork, Fetched } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

import type { NotifyOffer } from "./notify-offer.svelte.ts";

/** Backup work as a page shows it while it runs long. */
export interface LongJob {
  /** What the work is doing, as the bar is named. */
  readonly name: string;
  /** The same as a line of its own. */
  readonly words: string;
  /** How much of a file has arrived in percent, or nothing while no end is known. */
  readonly percent: number | undefined;
  readonly cancel: (() => void) | undefined;
  /** Where the work offers a notification for its end. */
  readonly notify?: NotifyOffer | undefined;
}

/** What runs long in the status block, each kind of work in a place it keeps: a backup, a restore or Undo, then a fetch with its Cancel last. */
export type ShownJobs = readonly [
  backup: LongJob | undefined,
  restore: LongJob | undefined,
  fetch: LongJob | undefined,
];

type Stage = Pick<LongJob, "name" | "words">;

const WHOLE = 100;

function checking(): Stage {
  return { name: m.backups_job_checking(), words: m.backups_checking() };
}

function restoring(): Stage {
  return { name: m.backups_job_restoring(), words: m.backups_restoring() };
}

function stageOf({ kind, stage }: BackupWork): Stage {
  switch (kind.kind) {
    case "gettingFile":
      return stage === "checking"
        ? checking()
        : { name: m.backups_job_getting(), words: m.backups_getting() };
    case "restoring":
      return stage === "keepingCopy"
        ? { name: m.backups_job_keeping(), words: m.backups_keeping_copy() }
        : restoring();
    case "undoing":
      return { name: m.backups_job_undoing(), words: m.backups_undoing() };
    case "savingCopy":
      return { name: m.backups_job_saving(), words: m.backups_copy_saving() };
    case "backingUp":
    case "automaticRun":
      return {
        name: m.backups_job_backing_up(),
        words: m.backups_backing_up(),
      };
  }
}

/** A size the folder lists may be missing or wrong, so the bar fills only while no more than that has arrived. */
export function percentFetched(fetched: Fetched | null): number | undefined {
  if (fetched === null || fetched.listedBytes === null) {
    return undefined;
  }
  const { bytes, listedBytes } = fetched;
  return bytes > 0 && bytes <= listedBytes
    ? Math.floor((WHOLE * bytes) / listedBytes)
    : undefined;
}

/** A backup somebody chose can be given up while its file arrives and is checked, and nothing else can. */
function canCancel({ kind, stage }: BackupWork): boolean {
  return (
    (stage === "gettingFile" || stage === "checking") &&
    kind.kind === "gettingFile" &&
    kind.source.kind !== "home"
  );
}

/** Whether a row of buttons stands under the work's bar. */
export function hasActions(job: LongJob | undefined): boolean {
  return job?.cancel !== undefined || job?.notify?.isShown === true;
}

export function longJob(
  work: BackupWork,
  cancel: (id: number) => void,
  notify?: NotifyOffer,
): LongJob {
  return {
    ...stageOf(work),
    percent:
      work.stage === "gettingFile" && work.kind.kind === "gettingFile"
        ? percentFetched(work.fetched)
        : undefined,
    cancel: canCancel(work)
      ? () => {
          cancel(work.id);
        }
      : undefined,
    notify,
  };
}

/** A fetch or a restore as it is shown in the moment the list of work does not tell of it. */
export function unlistedJob(stage: "checking" | "restoring"): LongJob {
  return {
    ...(stage === "checking" ? checking() : restoring()),
    percent: undefined,
    cancel: undefined,
  };
}
