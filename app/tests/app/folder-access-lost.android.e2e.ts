import { expect, onTestFinished, test } from "vitest";

import { ANDROID_TEST_APP_ID, adbShell } from "./android-settings.ts";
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
import {
  openFirstBook,
  openNeedsAttention,
  problemRow,
  RETURN_TIMEOUT_MS,
  unlinkEveryFolder,
} from "./linked-folder.ts";
import { type Locator, pollUntil, type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 360_000;
const APP_DETAILS = "android.settings.APPLICATION_DETAILS_SETTINGS";
const STORAGE_AND_CACHE = xpath("//*[starts-with(@text, 'Storage')]");
const CLEAR_ACCESS = xpath(
  "//*[@resource-id='com.android.settings:id/button'][@text='CLEAR ACCESS' or @text='Clear access']",
);
const ROW_TIMEOUT_MS = 30_000;
const ROW_SETTLES_MS = 2_000;
const SCREEN_SIZE = /(\d+)x(\d+)$/;
const SLOW_ENOUGH_NOT_TO_FLING_MS = 1_000;

async function scrollDownALittle(): Promise<void> {
  const size = SCREEN_SIZE.exec(await adbShell("wm", "size"));
  const [middle, height] = [Number(size?.[1]) / 2, Number(size?.[2])];
  await adbShell(
    "input",
    "swipe",
    ...[middle, height * 0.6, middle, height * 0.3].map((place) =>
      String(Math.round(place)),
    ),
    String(SLOW_ENOUGH_NOT_TO_FLING_MS),
  );
}

/** Settings keeps a row below the fold out of what a driver sees, and the driver's own scroll takes the page folding its title for the end of the list. */
async function scrollToAndTap(session: Session, row: Locator): Promise<void> {
  const shown = await pollUntil(
    async () => {
      const found = await session.findWithin(row, ROW_SETTLES_MS);
      if (found === undefined) {
        await scrollDownALittle();
      }
      return found;
    },
    ROW_TIMEOUT_MS,
    `the row at ${row.value}`,
  );
  await shown.click();
}

/** Taps Clear access on the app's own storage page in Android's Settings, which takes back every folder a person granted it. */
async function clearFolderAccess(session: Session): Promise<void> {
  await adbShell(
    "am",
    "start",
    "-W",
    "-a",
    APP_DETAILS,
    "-d",
    `package:${ANDROID_TEST_APP_ID}`,
  );
  await session.inNativeContext(async () => {
    await scrollToAndTap(session, STORAGE_AND_CACHE);
    await scrollToAndTap(session, CLEAR_ACCESS);
  });
}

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
