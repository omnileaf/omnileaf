import { CircleCheck } from "@lucide/svelte";

import { assertNever } from "#lib/assert-never.ts";
import type { commands, RestoreOutcome } from "#lib/ipc/bindings.ts";
import type { Notices } from "#lib/notices/notices.ts";

import type { EndedWork, PageBackupWork } from "./backup-work.svelte.ts";
import { type BackupsCommands, BackupsPage } from "./backups-page.svelte.ts";
import {
  keepsBackup,
  type RestoreCommands,
  restoredOlderNotice,
  RestoreFlow,
} from "./restore-flow.svelte.ts";
import { SaveCopy } from "./save-copy.svelte.ts";

export interface ResultsTold {
  readonly commands: BackupsCommands &
    RestoreCommands &
    Pick<typeof commands, "saveBackupCopy">;
  readonly works: PageBackupWork;
  readonly notices: () => Pick<Notices, "show" | "withdraw" | "offerUndo">;
  /** False during the first launch, where an Undo would leave a library half set up. */
  readonly offersUndo: () => boolean;
  readonly isUndoOn: () => boolean;
  readonly usesStandIns: () => boolean;
}

/** Tells results of backup work with the words of the page that began it, once that page is gone. */
export function backupResultsTeller({
  commands,
  works,
  notices,
  offersUndo,
  isUndoOn,
  usesStandIns,
}: ResultsTold): (work: EndedWork) => void {
  const backups = new BackupsPage(commands, notices, undefined, works);
  const copy = new SaveCopy(commands.saveBackupCopy, notices, usesStandIns);
  copy.dispose();
  const restore = new RestoreFlow(
    commands,
    () => ({
      show: (notice) => {
        notices().show(notice);
      },
      withdraw: (notice) => {
        notices().withdraw(notice);
      },
      offerUndo: (offer) => {
        if (offersUndo()) {
          notices().offerUndo(offer);
        } else {
          notices().show({
            tone: "plain",
            icon: CircleCheck,
            title: offer.title,
          });
        }
      },
    }),
    () => Promise.resolve(),
    isUndoOn,
    { works, offersRetry: false },
  );

  return ({ kind, outcome }) => {
    switch (outcome.kind) {
      case "chosen":
        tellRefused(outcome.chosen);
        return;
      case "chosenAtHome":
        tellRefused(outcome.home.chosen);
        return;
      case "restoreEnded":
        tellRestored(kind, outcome.outcome);
        return;
      case "undoEnded":
        restore.tellUndone(outcome.outcome);
        return;
      case "backedUp":
        backups.tell(outcome);
        return;
      case "copySaved":
        copy.tell(outcome.outcome);
        return;
      case "notFinished":
        restore.tellNotFinished(
          kind.kind === "undoing" ? "undoing" : "restoring",
        );
        return;
      case "broke":
        tellBroke(kind.kind);
        return;
      case "automaticRunEnded":
        return;
      default:
        assertNever(outcome);
    }
  };

  function tellRestored(
    kind: EndedWork["kind"],
    outcome: RestoreOutcome,
  ): void {
    if (
      (kind.kind === "restoring" || kind.kind === "undoing") &&
      kind.previewed !== null &&
      keepsBackup(outcome)
    ) {
      void commands.discardChosenBackup(kind.previewed.handle);
    }
    const olderDay =
      kind.kind === "restoring" && kind.source.kind === "home"
        ? kind.source.olderDay
        : null;
    if (outcome.kind === "restored" && olderDay !== null) {
      notices().show(restoredOlderNotice(olderDay));
    } else {
      restore.tellRestored(outcome);
    }
  }

  function tellRefused(
    chosen: Extract<EndedWork["outcome"], { kind: "chosen" }>["chosen"],
  ): void {
    if (chosen.kind === "refused") {
      restore.tellNotChosen(chosen.refusal);
    }
  }

  /** Says what broke; of a restore or its Undo nothing tells whether it happened, so nothing is claimed. */
  function tellBroke(kind: EndedWork["kind"]["kind"]): void {
    switch (kind) {
      case "gettingFile":
        restore.tellNotChosen(undefined);
        return;
      case "backingUp":
        backups.tell({ kind: "broke" });
        return;
      case "savingCopy":
        copy.tell(undefined);
        return;
      case "restoring":
      case "undoing":
      case "automaticRun":
        return;
      default:
        assertNever(kind);
    }
  }
}
