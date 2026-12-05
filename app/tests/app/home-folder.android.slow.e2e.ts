import { expect, test } from "vitest";

import {
  mainNavigationLink,
  openLibraryPage,
  describeOnEmulator,
} from "./app-session.ts";
import { withDocumentsFixture } from "./documents-fixture.ts";
import { type Session, xpath } from "./webdriver.ts";

const FOLDER_LISTED_TIMEOUT_MS = 5_000;
const PICKER_TIMEOUT_MS = 30_000;
const MOVE_TIMEOUT_MS = 60_000;
const TEST_TIMEOUT_MS = 5 * 60_000;

const SETTINGS_LINK = mainNavigationLink("Settings");
const LIBRARY_SETTINGS_LINK = xpath("//main//a[@href='/settings/library']");
const HOME_FOLDER_ROW = xpath(
  "//main//button[@aria-labelledby][@aria-describedby]",
);
const DOCUMENTS_FOLDER = xpath("//*[@text='Documents']");
const USE_THIS_FOLDER = xpath(
  "//*[@text='Use this folder' or @text='USE THIS FOLDER']",
);
const ALLOW_ACCESS = xpath("//*[@resource-id='android:id/button1']");

describeOnEmulator("home folder", (appSession) => {
  /** The picker opens at the top of the storage on some phones and in Documents on others, and it asks for the grant before it hands the tree back. */
  async function pickHomeFolder(session: Session, name: string): Promise<void> {
    const pickedFolder = xpath(`//*[@text='${name}']`);
    await session.inNativeContext(async () => {
      const listed = await session.findWithin(
        pickedFolder,
        FOLDER_LISTED_TIMEOUT_MS,
      );
      if (listed === undefined) {
        await (
          await session.waitFor(DOCUMENTS_FOLDER, PICKER_TIMEOUT_MS)
        ).click();
      }
      await (await session.waitFor(pickedFolder, PICKER_TIMEOUT_MS)).click();
      await (await session.waitFor(USE_THIS_FOLDER, PICKER_TIMEOUT_MS)).click();
      await (await session.waitFor(ALLOW_ACCESS, PICKER_TIMEOUT_MS)).click();
    });
  }

  async function openLibrarySettings(): Promise<void> {
    await openLibraryPage(appSession());
    await (await appSession().waitFor(SETTINGS_LINK)).click();
    await (await appSession().waitFor(LIBRARY_SETTINGS_LINK)).click();
  }

  test(
    "picks the home folder through the picker",
    () =>
      withDocumentsFixture("Omnileaf Home Test", async (fixture) => {
        await openLibrarySettings();

        await (await appSession().waitFor(HOME_FOLDER_ROW)).click();
        await pickHomeFolder(appSession(), fixture.name);
        const suffix = `› Documents › ${fixture.name}`;

        const moved = await appSession().waitFor(
          xpath(`//main//code[contains(normalize-space(), '${suffix}')]`),
          MOVE_TIMEOUT_MS,
        );
        expect(await moved.text()).toContain(suffix);
      }),
    TEST_TIMEOUT_MS,
  );
});
