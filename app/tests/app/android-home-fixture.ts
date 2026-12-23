import { mainNavigationLink, openLibraryPage } from "./app-session.ts";
import type { DocumentsFixture } from "./documents-fixture.ts";
import { type Session, xpath } from "./webdriver.ts";

const PICKER_TIMEOUT_MS = 30_000;
const FOLDER_LISTED_TIMEOUT_MS = 5_000;
const MOVE_TIMEOUT_MS = 60_000;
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

/** The picker opens at the top of the storage on some phones and in Documents on others, and it asks for the grant before it hands the tree back. */
export async function pickHomeFolder(
  session: Session,
  name: string,
): Promise<void> {
  const pickedFolder = xpath(`//*[@text='${name}']`);
  await session.inNativeContext(async () => {
    const shown = await session.findWithin(
      pickedFolder,
      FOLDER_LISTED_TIMEOUT_MS,
    );
    if (shown === undefined) {
      await (
        await session.waitFor(DOCUMENTS_FOLDER, PICKER_TIMEOUT_MS)
      ).click();
    }
    await (await session.waitFor(pickedFolder, PICKER_TIMEOUT_MS)).click();
    await (await session.waitFor(USE_THIS_FOLDER, PICKER_TIMEOUT_MS)).click();
    await (await session.waitFor(ALLOW_ACCESS, PICKER_TIMEOUT_MS)).click();
  });
}

export async function openLibrarySettings(session: Session): Promise<void> {
  await openLibraryPage(session);
  await (await session.waitFor(SETTINGS_LINK)).click();
  await (await session.waitFor(LIBRARY_SETTINGS_LINK)).click();
}

export async function chooseHome(
  session: Session,
  home: DocumentsFixture,
): Promise<void> {
  await openLibrarySettings(session);
  await (await session.waitFor(HOME_FOLDER_ROW)).click();
  await pickHomeFolder(session, home.name);
  await session.waitFor(
    xpath(
      `//main//code[contains(normalize-space(), '› Documents › ${home.name}')]`,
    ),
    MOVE_TIMEOUT_MS,
  );
  await openLibraryPage(session);
}
