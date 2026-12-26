import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { afterAll, beforeAll } from "vitest";

import {
  clickRowOfPage,
  FINISHED_SCAN_REPORT,
  mainNavigationLink,
  openLibraryPage,
} from "./app-session.ts";
import { adbShell } from "./android-settings.ts";
import {
  createDocumentsFixture,
  type DocumentsFixture,
} from "./documents-fixture.ts";
import { listedInPicker, openFolderInPicker } from "./documents-picker.ts";
import { createSampleLibrary, SAMPLE_LIBRARY } from "./sample-library.ts";
import { type Session, xpath } from "./webdriver.ts";

const BACK_KEY = 4;
const ADB_TIMEOUT_MS = 30_000;
const PICKER_APPEARS_TIMEOUT_MS = 30_000;
const SCAN_TIMEOUT_MS = 60_000;
const SETUP_TIMEOUT_MS = 180_000;

const SETTINGS_LINK = mainNavigationLink("Settings");
const LIBRARY_SETTINGS_LINK = xpath("//main//a[@href='/settings/library']");
const ADD_FOLDER_BUTTON = xpath("//button[normalize-space()='Add a folder']");

const SHOW_ROOTS = xpath("//*[@content-desc='Show roots']");
const SD_CARD_ROOT = xpath(
  "//*[@resource-id='com.android.documentsui:id/roots_list']//*[@resource-id='android:id/title'][contains(@text, 'SD card')]",
);
const DEVICE_STORAGE_CRUMB = xpath(
  "(//*[contains(@resource-id, ':id/breadcrumb_text')])[1]",
);
const PICKER_BUTTON = "//*[@resource-id='android:id/button1']";
const USE_THIS_FOLDER = xpath(
  `${PICKER_BUTTON}[@text='USE THIS FOLDER' or @text='Use this folder']`,
);
const ALLOW = xpath(`${PICKER_BUTTON}[@text='ALLOW' or @text='Allow']`);

const run = promisify(execFile);

async function adb(...args: string[]): Promise<void> {
  await run("adb", args, { timeout: ADB_TIMEOUT_MS });
}

export interface FolderInFiles {
  readonly name: string;
  readonly parent: string;
}

export interface SampleLibraryFixture extends FolderInFiles {
  moveAway(): Promise<FolderInFiles>;
  empty(): Promise<void>;
  readonly remove: () => Promise<void>;
}

export async function fillSampleLibrary(
  fixture: DocumentsFixture,
): Promise<SampleLibraryFixture> {
  const name = `${SAMPLE_LIBRARY.name} ${fixture.id}`;
  const path = `${fixture.path}/${name}`;
  const sample = await createSampleLibrary();
  try {
    await adb("push", sample.folder, path);
  } finally {
    await sample.remove();
  }
  return {
    name,
    parent: fixture.name,
    moveAway: async () => {
      const movedName = `${name} moved away`;
      await adbShell("mv", `'${path}'`, `'${fixture.path}/${movedName}'`);
      return { name: movedName, parent: fixture.name };
    },
    empty: async () => {
      await adbShell("rm", "-rf", `'${path}'/*`);
    },
    remove: fixture.remove,
  };
}

export async function createSampleLibraryOnDevice(): Promise<SampleLibraryFixture> {
  const fixture = await createDocumentsFixture("Omnileaf E2E");
  try {
    return await fillSampleLibrary(fixture);
  } catch (error) {
    await fixture.remove();
    throw error;
  }
}

export async function withSampleLibraryOnDevice(
  use: (sample: SampleLibraryFixture) => Promise<void>,
): Promise<void> {
  const sample = await createSampleLibraryOnDevice();
  try {
    await use(sample);
  } finally {
    await sample.remove();
  }
}

export function useSampleLibraryFromFiles(
  appSession: () => Session,
  addTo: (library: string) => Promise<void> = async () => {},
): void {
  let documents: DocumentsFixture | undefined;
  let setup: Promise<void> | undefined;
  beforeAll(() => {
    setup = (async () => {
      documents = await createDocumentsFixture("Omnileaf E2E");
      const sample = await fillSampleLibrary(documents);
      await addTo(`${documents.path}/${sample.name}`);
      await addSampleLibraryFromFiles(appSession(), sample);
    })();
    return setup;
  }, SETUP_TIMEOUT_MS);
  afterAll(async () => {
    await setup?.catch(() => undefined);
    await documents?.remove();
  });
}

async function useListedFolder(
  session: Session,
  name: string,
  timeoutMs?: number,
): Promise<void> {
  await (await session.waitFor(listedInPicker(name), timeoutMs)).click();
  await (await session.waitFor(USE_THIS_FOLDER)).click();
  await (await session.waitFor(ALLOW)).click();
}

/** Walks the Files picker from the shared Documents folder, since it reopens where it was last left, for a session already on the native screen. */
export async function pickOnTheNativeScreen(
  session: Session,
  sample: FolderInFiles,
): Promise<void> {
  await openFolderInPicker(session, sample.parent);
  await useListedFolder(session, sample.name);
}

export async function pickSampleLibrary(
  session: Session,
  sample: FolderInFiles,
): Promise<void> {
  await session.inNativeContext(() => pickOnTheNativeScreen(session, sample));
}

/** Picks a folder from the list the Files picker opens on, which for a folder that went is the one that held it. */
export async function pickWhereThePickerOpened(
  session: Session,
  { name }: FolderInFiles,
): Promise<void> {
  await session.inNativeContext(() =>
    useListedFolder(session, name, PICKER_APPEARS_TIMEOUT_MS),
  );
}

export async function pickSampleLibraryOnSdCard(
  session: Session,
  sample: FolderInFiles,
): Promise<void> {
  await session.inNativeContext(async () => {
    await (
      await session.waitFor(SHOW_ROOTS, PICKER_APPEARS_TIMEOUT_MS)
    ).click();
    await (await session.waitFor(SD_CARD_ROOT)).click();
    await (await session.waitFor(listedInPicker("Documents"))).click();
    await (await session.waitFor(listedInPicker(sample.parent))).click();
    await useListedFolder(session, sample.name);
  });
}

export async function cancelFilesPicker(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await session.waitFor(USE_THIS_FOLDER, PICKER_APPEARS_TIMEOUT_MS);
    await (await session.waitFor(DEVICE_STORAGE_CRUMB)).click();
    await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
  });
}

export async function addSampleLibraryFromFiles(
  session: Session,
  sample: FolderInFiles,
  pick = pickSampleLibrary,
): Promise<void> {
  await openLibraryPage(session);
  await (await session.waitFor(SETTINGS_LINK)).click();
  await clickRowOfPage(session, LIBRARY_SETTINGS_LINK);
  await clickRowOfPage(session, ADD_FOLDER_BUTTON);
  await pick(session, sample);
  await session.waitFor(FINISHED_SCAN_REPORT, SCAN_TIMEOUT_MS);
  await openLibraryPage(session);
}
