import type { Session } from "./webdriver.ts";

/** Reads the scans last, so that one still at work on the books it has counted so far is never missed. */
function areAddedScript(folder: string): string {
  return `
    const { invoke } = window.__TAURI_INTERNALS__;
    return invoke("library_folders", { after: null })
      .then(({ folders }) => folders.find(({ name }) => name === ${JSON.stringify(folder)}))
      .then((folder) => folder === undefined ? 0 : invoke("library_folder_book_count", { id: folder.id }))
      .then((books) => books > 0 && invoke("library_folder_scans")
        .then((scans) => scans.every(({ task }) => task.step.kind !== "running" && task.step.kind !== "queued")));`;
}

/** Asks the library itself, since the notice that tells of new books can come and go while the driver is on its way back from the Files picker. */
export async function waitUntilBooksAreAdded(
  session: Session,
  folder: string,
  timeoutMs: number,
): Promise<void> {
  await session.waitUntil(
    areAddedScript(folder),
    `the books of ${folder} in the library`,
    timeoutMs,
  );
}
