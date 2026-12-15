import { expect, test } from "vitest";

import {
  describeOnEmulator,
  mainNavigationLink,
  openLibraryPage,
} from "./app-session.ts";
import {
  pickSampleLibrary,
  type SampleLibraryFixture,
  withSampleLibraryOnDevice,
} from "./files-sample-library.ts";
import { pollUntil, type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 360_000;
const ROW_TIMEOUT_MS = 60_000;
const UNDO_WINDOW_MS = 10_000;

const SETTINGS_LINK = mainNavigationLink("Settings");
const LIBRARY_SETTINGS_LINK = xpath("//main//a[@href='/settings/library']");
const ADD_A_FOLDER = xpath(
  "//main//button[normalize-space()='Add a folder' and not(@disabled)]",
);

function folderRow(sample: SampleLibraryFixture) {
  return xpath(`//main//li[.//*[normalize-space()='${sample.name}']]`);
}

function removeButton(sample: SampleLibraryFixture) {
  return xpath(`//main//button[@aria-label='Remove ${sample.name}']`);
}

async function openLibrarySettings(session: Session): Promise<void> {
  await openLibraryPage(session);
  await (await session.waitFor(SETTINGS_LINK)).click();
  await (await session.waitFor(LIBRARY_SETTINGS_LINK)).click();
}

async function removeIfListed(
  session: Session,
  sample: SampleLibraryFixture,
): Promise<void> {
  if ((await session.findWithin(removeButton(sample), 0)) !== undefined) {
    await removeFolder(session, sample);
  }
}

async function removeFolder(
  session: Session,
  sample: SampleLibraryFixture,
): Promise<void> {
  await (await session.waitFor(removeButton(sample))).click();
  await new Promise((waited) => setTimeout(waited, UNDO_WINDOW_MS));
  await pollUntil(
    async () =>
      (await session.findWithin(folderRow(sample), 0)) === undefined
        ? true
        : undefined,
    ROW_TIMEOUT_MS,
    "the removed folder's row to go",
  );
}

describeOnEmulator("folder imports", (appSession) => {
  test(
    "adds a second folder from the picker while the first is listed, removes the second and keeps the first, and leaves no folder behind even when a step fails",
    { timeout: TEST_TIMEOUT_MS },
    () =>
      withSampleLibraryOnDevice((first) =>
        withSampleLibraryOnDevice(async (second) => {
          const session = appSession();
          try {
            await openLibrarySettings(session);
            await (await session.waitFor(ADD_A_FOLDER)).click();
            await pickSampleLibrary(session, first);
            await session.waitFor(folderRow(first), ROW_TIMEOUT_MS);
            await (await session.waitFor(ADD_A_FOLDER)).click();
            await pickSampleLibrary(session, second);
            await session.waitFor(folderRow(second), ROW_TIMEOUT_MS);

            await removeFolder(session, second);
            expect(await session.findWithin(folderRow(first), 0)).toBeDefined();
          } finally {
            await openLibrarySettings(session);
            await removeIfListed(session, second);
            await removeIfListed(session, first);
          }
        }),
      ),
  );
});
