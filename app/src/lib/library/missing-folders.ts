import { reportFailure } from "#lib/errors/report-failure.ts";
import { commands, type LibraryFolder } from "#lib/ipc/bindings.ts";
import { ownExcursions } from "#lib/page/own-excursions.ts";

import { rescanFolderOnce } from "./rescan-folder.ts";

async function rescanUnlessSeenTo(folder: LibraryFolder["id"]): Promise<void> {
  if (!(await ownExcursions.seesTo(folder))) {
    await rescanFolderOnce(folder);
  }
}

async function rescanWaitingFolders(): Promise<void> {
  const waiting = await commands.waitingLibraryFolders();
  if (waiting.status === "error") {
    reportFailure(waiting.error);
    return;
  }
  await Promise.all(waiting.data.map(rescanUnlessSeenTo));
}

/** Reads which folders are missing, then has each folder left out of them for only waiting to be read again rescanned. */
export async function askMissingFolders(): ReturnType<
  typeof commands.missingLibraryFolders
> {
  const missing = await commands.missingLibraryFolders();
  if (missing.status === "ok") {
    rescanWaitingFolders().catch(reportFailure);
  }
  return missing;
}
