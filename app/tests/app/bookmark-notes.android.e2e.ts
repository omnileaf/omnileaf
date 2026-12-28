import { afterEach, beforeAll, expect, test } from "vitest";

import {
  clickWhenShown,
  describeOnEmulator,
  SHOWN_PATH,
} from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { pageShownScript } from "./page-shown.ts";
import {
  FIRST_SERIES_COVER,
  ON_THE_BOOK,
  showTheBooks,
} from "./sample-book.ts";
import { type Session, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const PRIVATE_NOTE = "Synthetic note for a sample page";
const NOTE = JSON.stringify(PRIVATE_NOTE);
const NOTE_FIELD = "[role=dialog] textarea[data-slot=textarea]";
const READ_NOTE = `document.querySelector(${JSON.stringify(NOTE_FIELD)})`;
const TOGGLE_SCREENSHOT_MODE = `window.dispatchEvent(new KeyboardEvent("keydown", {
  key: "H", code: "KeyH", ctrlKey: true, shiftKey: true, cancelable: true
})); return true;`;
const SAVED_NOTE_SHOWN = `const field = ${READ_NOTE};
return field?.value === ${NOTE} && !field.disabled
  && [...document.querySelectorAll('[role=dialog] li button')].some((entry) => entry.textContent.includes(${NOTE}));`;
const NATIVE_NOTE_READ = `const book = location.pathname.split("/").at(-1);
return window.__TAURI_INTERNALS__.invoke("bookmark_note", { book, page: 0 })`;
const NATIVE_NOTE_MASKED = `${NATIVE_NOTE_READ}
  .then(() => false, (error) => error?.code === "bookmarkNotesUnavailable");`;
const NATIVE_NOTE_ABSENT = `${NATIVE_NOTE_READ}.then((note) => note === null);`;
const NOTE_HIDDEN = `return ${READ_NOTE} === null
  && !document.body.textContent.includes(${NOTE})
  && ![...document.querySelectorAll("button")].some((button) => button.getAttribute("role") === "tab" && button.textContent.trim() === "Notes");`;
const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}`;

const REVEAL = xpath("//button[@aria-label='Show the controls']");
const SETTINGS = xpath("//button[@aria-label='Reading settings']");
const CLOSE = xpath("//button[@aria-label='Close reading settings']");
const NOTES = xpath("//button[@role='tab'][normalize-space()='Notes']");
const ADD = xpath("//button[normalize-space()='Add bookmark'][not(@disabled)]");
const REMOVE = xpath("//button[@aria-label='Remove bookmark on page 1']");
const UNDO_REMOVAL = xpath(
  "//*[@data-sonner-toast][.//*[normalize-space()='Bookmark on page 1 removed']]//button[normalize-space()='Undo']",
);
const SETTINGS_CLOSED =
  'return !document.querySelector("[data-dialog-content]") && !document.querySelector("[data-dialog-overlay]");';
const OUTSIDE_READER = "return !location.pathname.startsWith('/read/');";

async function openBook(session: Session, volume: number): Promise<void> {
  await showTheBooks(session);
  await clickWhenShown(
    session,
    xpath(
      `//ul[@aria-label='Volumes']/li[${String(volume)}]//a[starts-with(@href, '/read/')]`,
    ),
  );
  await session.waitUntil(pageShownScript(1), "the first sample page");
}

async function openNotes(session: Session): Promise<void> {
  const reveal = await session.findWithin(REVEAL, 0);
  await reveal?.click();
  await clickWhenShown(session, SETTINGS);
  await clickWhenShown(session, NOTES);
}

async function closeSettings(session: Session): Promise<void> {
  const close = await session.findWithin(CLOSE, 0);
  await close?.click();
  await session.waitUntil(SETTINGS_CLOSED, "the settings sheet closed");
}

async function leaveBook(session: Session): Promise<void> {
  await closeSettings(session);
  await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
  await session.waitUntil(OUTSIDE_READER, "the series reopened");
}

async function saveNote(session: Session): Promise<void> {
  await openNotes(session);
  await session.waitUntil(
    `return ${READ_NOTE}?.disabled === false;`,
    "the note editor ready",
  );
  const entered = await session.run(`const field = ${READ_NOTE};
if (field === null || field.disabled) return false;
field.value = ${NOTE};
field.dispatchEvent(new Event("input", { bubbles: true }));
return true;`);
  expect(entered).toBe(true);
  await clickWhenShown(session, ADD);
  await session.waitUntil(SAVED_NOTE_SHOWN, "the synthetic note confirmed");
}

describeOnEmulator(
  "Private bookmark notes in the installed Android reader",
  (appSession) => {
    useSampleLibraryFromFiles(appSession);

    beforeAll(async () => {
      await appSession().run(SKIP_READER_GUIDES);
    });

    afterEach(async () => {
      const session = appSession();
      if ((await session.run(ON_THE_BOOK)) === true) {
        await leaveBook(session);
      }
    });

    test("reopens a saved bookmark note and restores its text through Undo", async () => {
      const session = appSession();
      await clickWhenShown(session, FIRST_SERIES_COVER);
      await openBook(session, 1);
      const book = await session.run(SHOWN_PATH);
      await saveNote(session);

      await leaveBook(session);
      await openBook(session, 1);
      expect(await session.run(SHOWN_PATH)).toBe(book);
      await openNotes(session);
      await session.waitUntil(
        SAVED_NOTE_SHOWN,
        "the note read back after reopening",
      );

      await clickWhenShown(session, REMOVE);
      await session.waitUntil(
        SETTINGS_CLOSED,
        "the settings sheet closed after removal",
      );
      await session.waitUntil(
        NATIVE_NOTE_ABSENT,
        "the note removed in the library",
      );
      await clickWhenShown(session, UNDO_REMOVAL);
      await openNotes(session);

      await session.waitUntil(
        SAVED_NOTE_SHOWN,
        "the restored note in the editor and saved pages",
      );
    });

    test("hides a saved note in the reader and through native IPC in Screenshot mode", async () => {
      const session = appSession();
      await clickWhenShown(session, FIRST_SERIES_COVER);
      await openBook(session, 2);
      await saveNote(session);

      await session.run(TOGGLE_SCREENSHOT_MODE);
      try {
        await session.waitUntil(NOTE_HIDDEN, "the note hidden from the reader");
        await session.waitUntil(
          NATIVE_NOTE_MASKED,
          "native note reads refused while masked",
        );
      } finally {
        await session.run(TOGGLE_SCREENSHOT_MODE);
      }

      await clickWhenShown(session, NOTES);
      await session.waitUntil(
        SAVED_NOTE_SHOWN,
        "the saved note visible after unmasking",
      );
      expect(await session.run(SAVED_NOTE_SHOWN)).toBe(true);
    });
  },
);
