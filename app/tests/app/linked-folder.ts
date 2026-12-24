import { setTimeout as delay } from "node:timers/promises";

import { mainNavigationLink, openLibraryPage } from "./app-session.ts";
import { ON_THE_BOOK } from "./sample-book.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

export const RETURN_TIMEOUT_MS = 60_000;
const BACK_SETTLES_MS = 1_000;
export const SERIES_TITLE = "Sample Series 01";

const SETTINGS_LINK = mainNavigationLink("Settings");
const NEEDS_ATTENTION = xpath(
  "//main//button[@aria-haspopup='dialog'][.//*[normalize-space()='Needs attention']]",
);
export const SERIES_COVER = xpath(
  `//ul[@aria-label='Series']//a[.//*[normalize-space()='${SERIES_TITLE}']]`,
);
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const PAGE_SHOWN = `return location.pathname.startsWith('/read/')
  && [...document.querySelectorAll("main img")].some((image) => image.complete && image.naturalWidth > 0);`;

export function folderCard(title: string): string {
  return `//main//*[@role='status'][.//*[normalize-space()='${title}']]`;
}

/** Opens the list of what needs attention from Settings, where each folder is a row named by its problem. */
export async function openNeedsAttention(session: Session): Promise<void> {
  await openLibraryPage(session);
  await (await session.waitFor(SETTINGS_LINK)).click();
  await (await session.waitFor(NEEDS_ATTENTION, RETURN_TIMEOUT_MS)).click();
}

export function problemRow(title: string): string {
  return `//*[@role='dialog']//li[.//*[normalize-space()='${title}']]`;
}

async function leaveTheReader(session: Session): Promise<void> {
  await pollUntil(
    async () => {
      if ((await session.run(ON_THE_BOOK)) !== true) {
        return true;
      }
      await session.back();
      await delay(BACK_SETTLES_MS);
      return undefined;
    },
    RETURN_TIMEOUT_MS,
    "out of the reader",
  );
}

/** Leaves the reader and unlinks every folder a test linked, so the next one starts on a page with the tabs and none missing. */
export async function unlinkingFoldersAfter(
  session: Session,
  use: () => Promise<void>,
): Promise<void> {
  try {
    await use();
  } finally {
    await leaveTheReader(session);
    await session.run(
      `const { invoke } = window.__TAURI_INTERNALS__;
      return invoke("library_folders", { after: null })
        .then(({ folders }) => Promise.all(folders.filter(({ kind }) => kind === "linked").map(({ id }) => invoke("remove_library_folder", { id }))))
        .then(() => true);`,
    );
  }
}

export async function openFirstBook(session: Session): Promise<void> {
  await openLibraryPage(session);
  await (await session.waitFor(SERIES_COVER, RETURN_TIMEOUT_MS)).click();
  await (await session.waitFor(FIRST_BOOK)).click();
  await session.waitUntil(PAGE_SHOWN, "a page of the book", RETURN_TIMEOUT_MS);
}
