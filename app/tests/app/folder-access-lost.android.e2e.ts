import { expect, onTestFinished, test } from "vitest";

import {
  bringAppBack,
  putAppInTheBackground,
  restartAppAsAndroidWould,
} from "./app-in-background.ts";
import { describeOnEmulator, SHOWN_PATH } from "./app-session.ts";
import {
  addSampleLibraryFromFiles,
  createSampleLibraryOnDevice,
  pickWhereThePickerOpened,
  type SampleLibraryFixture,
} from "./files-sample-library.ts";
import { clearFolderAccess } from "./folder-access.ts";
import {
  openFirstBook,
  openNeedsAttention,
  problemRow,
  RETURN_TIMEOUT_MS,
  unlinkEveryFolder,
} from "./linked-folder.ts";
import { type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 360_000;

function rowButton(title: string, button: string) {
  return xpath(`${problemRow(title)}//button[normalize-space()='${button}']`);
}

async function waitUntilNothingIsWrongWith(
  session: Session,
  name: string,
): Promise<void> {
  await session.waitUntil(
    `return window.__TAURI_INTERNALS__.invoke("missing_library_folders").then((missing) => missing.every(({ folder }) => folder.name !== ${JSON.stringify(name)}));`,
    `${name} to be there again`,
    RETURN_TIMEOUT_MS,
  );
}

async function expectFirstBookToOpen(session: Session): Promise<void> {
  await openFirstBook(session);
  expect(await session.run(SHOWN_PATH)).toMatch(/^\/read\//);
}

describeOnEmulator(
  "folder access lost",
  (appSession) => {
    async function withLinkedSample(
      use: (session: Session, sample: SampleLibraryFixture) => Promise<void>,
    ): Promise<void> {
      const sample = await createSampleLibraryOnDevice();
      onTestFinished(sample.remove);
      await addSampleLibraryFromFiles(appSession(), sample);
      await use(appSession(), sample);
    }

    test(
      "says a linked folder moved elsewhere isn't there, and finds it where it went",
      { timeout: TEST_TIMEOUT_MS },
      () =>
        withLinkedSample(async (session, sample) => {
          await putAppInTheBackground(session);
          const moved = await sample.moveAway();
          await bringAppBack(session);

          await openNeedsAttention(session);
          const find = await session.waitFor(
            rowButton(`${sample.name} isn’t there`, "Find it"),
            RETURN_TIMEOUT_MS,
          );
          await find.click();
          await pickWhereThePickerOpened(session, moved);

          await waitUntilNothingIsWrongWith(session, sample.name);
          await expectFirstBookToOpen(session);
        }),
    );

    test(
      "says Android took away access once a person cleared it in Settings, and opens the folder's books again once it's chosen again",
      { timeout: TEST_TIMEOUT_MS },
      () =>
        withLinkedSample(async (session, sample) => {
          await putAppInTheBackground(session);
          await clearFolderAccess(session);
          await bringAppBack(session);

          await openNeedsAttention(session);
          const chooseAgain = await session.waitFor(
            rowButton(`Omnileaf can’t open ${sample.name}`, "Choose it again"),
            RETURN_TIMEOUT_MS,
          );
          await chooseAgain.click();
          await pickWhereThePickerOpened(session, sample);

          await waitUntilNothingIsWrongWith(session, sample.name);
          await expectFirstBookToOpen(session);
        }),
    );

    test(
      "opens a linked folder's books with nothing chosen again after Android stopped the app",
      { timeout: TEST_TIMEOUT_MS },
      () =>
        withLinkedSample(async (session, sample) => {
          await restartAppAsAndroidWould(session);

          await waitUntilNothingIsWrongWith(session, sample.name);
          await expectFirstBookToOpen(session);
        }),
    );
  },
  unlinkEveryFolder,
);
