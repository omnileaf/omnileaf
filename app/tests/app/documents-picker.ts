import { adbShell } from "./android-settings.ts";
import { scrollToAndTap, topOfTheNavigationBar } from "./scroll-to-row.ts";
import { type Locator, pollUntil, type Session, xpath } from "./webdriver.ts";

const PICKER_TIMEOUT_MS = 30_000;
const PICKER_SETTLES_MS = 5_000;
const PICKER = "com.android.documentsui";
const BACK_KEY = 4;

const LIST = xpath("//*[@resource-id='com.android.documentsui:id/dir_list']");
/** Holds Save or Use this folder over the end of the list, in every picker but the Open one. */
const ANSWER_BAR = xpath(
  "//*[@resource-id='com.android.documentsui:id/container_save']",
);

const SHOW_ROOTS = xpath("//*[@content-desc='Show roots']");
const DOCUMENTS_CRUMB =
  "//*[@resource-id='com.android.documentsui:id/breadcrumb_text'][@text='Documents']";
const SAVE = xpath(
  "//*[@resource-id='android:id/button1'][@text='SAVE' or @text='Save']",
);
const OVERWRITE = xpath("//*[@resource-id='android:id/button1'][@text='OK']");

function pickerRoot(name: string): Locator {
  return xpath(
    `//*[@resource-id='com.android.documentsui:id/roots_list']//*[@resource-id='android:id/title'][@text='${name}']`,
  );
}

export function listedInPicker(name: string): Locator {
  return xpath(
    `//*[@resource-id='com.android.documentsui:id/dir_list']//*[@resource-id='android:id/title'][@text='${name}']`,
  );
}

const DOCUMENTS = xpath(
  `${DOCUMENTS_CRUMB} | ${listedInPicker("Documents").value}`,
);

/** Opens a folder or picks a file from the list the picker shows. */
export async function tapInPicker(
  session: Session,
  name: string,
  listTimeoutMs?: number,
): Promise<void> {
  await session.waitFor(LIST, listTimeoutMs);
  await scrollToAndTap(session, listedInPicker(name), async () => {
    const bar = await session.findWithin(ANSWER_BAR, 0);
    return bar === undefined ? topOfTheNavigationBar() : (await bar.rect()).y;
  });
}

/** The system picker opens at the storage root, at the folder it was told to start in or wherever it was last left, lists media roots beside the storage root, which it names after the device's model, and shows no roots at all when it has only one to choose folders from. */
async function openSharedDocuments(session: Session): Promise<void> {
  const documents = await session.findWithin(DOCUMENTS, PICKER_SETTLES_MS);
  if (documents !== undefined) {
    await documents.click();
    return;
  }
  const storage = await adbShell("getprop", "ro.product.model");
  await (await session.waitFor(SHOW_ROOTS, PICKER_TIMEOUT_MS)).click();
  await (await session.waitFor(pickerRoot(storage))).click();
  await tapInPicker(session, "Documents");
}

export async function openFolderInPicker(
  session: Session,
  folder: string,
): Promise<void> {
  await openSharedDocuments(session);
  await tapInPicker(session, folder);
}

/** Saves the document the Save picker names into a folder of the shared Documents folder. */
export async function saveInPicker(
  session: Session,
  folder: string,
): Promise<void> {
  await session.inNativeContext(async () => {
    await openFolderInPicker(session, folder);
    await (await session.waitFor(SAVE)).click();
  });
}

/** Saves over a file already in a folder of the shared Documents folder, acting just before the picker's own Overwrite is accepted. */
export async function saveOverInPicker(
  session: Session,
  folder: string,
  file: string,
  beforeOverwriting: () => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  await session.inNativeContext(async () => {
    await openFolderInPicker(session, folder);
    await tapInPicker(session, file);
    await (await session.waitFor(SAVE)).click();
    const overwrite = await session.waitFor(OVERWRITE);
    await beforeOverwriting();
    await overwrite.click();
  });
}

/** Opens a file in a folder of the shared Documents folder through the Open picker. */
export async function openInPicker(
  session: Session,
  folder: string,
  file: string,
): Promise<void> {
  await session.inNativeContext(async () => {
    await openFolderInPicker(session, folder);
    await tapInPicker(session, file);
  });
}

async function pickerClosed(session: Session): Promise<true | undefined> {
  if ((await session.runMobileCommand("getCurrentPackage", {})) !== PICKER) {
    return true;
  }
  await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
  return undefined;
}

export async function closeThePickerIfOpen(session: Session): Promise<void> {
  await session.inNativeContext(() =>
    pollUntil(
      () => pickerClosed(session),
      PICKER_TIMEOUT_MS,
      "the picker to close",
    ),
  );
}

async function pickerOpened(session: Session): Promise<void> {
  await pollUntil(
    async () =>
      (await session.runMobileCommand("getCurrentPackage", {})) === PICKER
        ? true
        : undefined,
    PICKER_TIMEOUT_MS,
    "the picker to open",
  );
}

export async function waitForThePicker(session: Session): Promise<void> {
  await session.inNativeContext(() => pickerOpened(session));
}

/** Leaves the picker with Back, pressed until it has gone, since the Save picker's first Back only hides the keyboard on its file name. */
export async function backOutOfThePicker(session: Session): Promise<void> {
  await session.inNativeContext(async () => {
    await pickerOpened(session);
    await pollUntil(
      () => pickerClosed(session),
      PICKER_TIMEOUT_MS,
      "the picker to close",
    );
  });
}

/** Presses Back once if a picker is open now. */
export async function pressBackInAnOpenPicker(session: Session): Promise<void> {
  await session.inNativeContext(() => pickerClosed(session));
}
